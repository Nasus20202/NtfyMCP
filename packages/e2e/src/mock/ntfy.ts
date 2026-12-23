import {
  ACCESS,
  ALICE,
  BOB,
  CAROL,
  CONFIG,
  LIMITS,
  type MockUser,
  OTHER_SERVER_URL,
  type Permission,
  SERVER_URL,
} from './data.ts';

/** One request that reached the mock, with the credential kept for assertions. */
export interface RecordedRequest {
  method: string;
  url: URL;
  /** The username the request was authenticated as; `*` for anonymous. */
  user: string;
  /** The raw Authorization header, to check what the Worker forwarded. */
  authorization: string | null;
  userAgent: string;
  /** The parsed JSON body, for requests that have one. */
  body?: unknown;
}

/** A stored ntfy event, as the JSON stream returns it. */
export interface StoredEvent {
  id: string;
  time: number;
  expires: number;
  event: 'message' | 'message_clear' | 'message_delete';
  topic: string;
  sequence_id?: string;
  title?: string;
  message?: string;
  priority?: number;
  tags?: string[];
  click?: string;
  icon?: string;
  actions?: unknown[];
  attachment?: { name: string; url: string };
  content_type?: string;
}

const TOPIC = /^[-_A-Za-z0-9]{1,64}$/;

/** ntfy's "publish as JSON" body; anything may be missing, and the mock checks what it relies on. */
interface PublishBody {
  topic?: string;
  message?: string;
  title?: string;
  priority?: number;
  tags?: string[];
  markdown?: boolean;
  click?: string;
  icon?: string;
  attach?: string;
  filename?: string;
  actions?: object[];
  delay?: string;
  email?: string;
  sequence_id?: string;
}
const CACHE_SECONDS = 12 * 60 * 60;
const MIN_DELAY = 10;
const MAX_DELAY = 3 * 24 * 60 * 60;
const PRIORITIES: Record<string, number> = { min: 1, low: 2, default: 3, high: 4, max: 5, urgent: 5 };

/** ntfy's error body: `{"code":40301,"http":403,"error":"forbidden","link":"…"}`. */
export class NtfyException extends Error {
  override name = 'NtfyException';
  readonly http: number;
  readonly code: number;
  readonly link: string | undefined;

  constructor(http: number, code: number, error: string, link?: string) {
    super(error);
    this.http = http;
    this.code = code;
    this.link = link;
  }

  toResponse(): Response {
    return Response.json(
      { code: this.code, http: this.http, error: this.message, ...(this.link && { link: this.link }) },
      { status: this.http },
    );
  }
}

const unauthorized = () =>
  new NtfyException(401, 40101, 'unauthorized', 'https://ntfy.sh/docs/publish/#authentication');
const forbidden = () =>
  new NtfyException(403, 40301, 'forbidden', 'https://ntfy.sh/docs/publish/#authentication');
const badTopic = () => new NtfyException(400, 40009, 'invalid request: topic invalid');

let counter = 0;
const newId = () => `m${String(++counter).padStart(11, '0')}`;

/**
 * A stand-in for one ntfy server, faithful to what the real one does (checked against ntfy 2.38 in Docker): access
 * control from `ACCESS`, errors as JSON with ntfy's codes, polls as newline-separated JSON, and updates, clears
 * and deletes as new events appended to the topic.
 */
export class MockNtfy {
  readonly origin: string;
  readonly requests: RecordedRequest[] = [];
  /** Every event ever stored, per topic, in order. */
  readonly topics = new Map<string, StoredEvent[]>();
  /** Set to make every request fail as if the server were down. */
  down = false;
  /** The clock, in Unix seconds; tests may move it. */
  now = () => Math.floor(Date.now() / 1000);

  readonly #users: MockUser[];
  readonly #tokens = new Map<string, MockUser>();

  constructor(options: { url: string; users: MockUser[] }) {
    this.origin = new URL(options.url).origin;
    this.#users = options.users;
    this.reset();
  }

  reset(): void {
    this.requests.length = 0;
    this.topics.clear();
    this.down = false;
    this.#tokens.clear();
    for (const user of this.#users) this.#tokens.set(user.token, user);
  }

  owns(url: URL): boolean {
    return url.origin === this.origin;
  }

  /** Requests that published, cleared or deleted something. */
  get writes(): RecordedRequest[] {
    return this.requests.filter((r) => r.method !== 'GET');
  }

  /** Events of a topic that are delivered (not scheduled for later). */
  delivered(topic: string): StoredEvent[] {
    return (this.topics.get(topic) ?? []).filter((e) => e.time <= this.now());
  }

  /** Stores a message as if someone else had published it. */
  seed(topic: string, fields: Partial<StoredEvent> = {}): StoredEvent {
    const kind = fields.event ?? 'message';
    const event: StoredEvent = {
      id: newId(),
      time: this.now(),
      expires: this.now() + CACHE_SECONDS,
      event: kind,
      topic,
      // Only messages have a text; clear and delete events name a sequence and nothing more.
      ...(kind === 'message' && { message: 'triggered' }),
      ...fields,
    };
    this.#append(event);
    return event;
  }

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const authorization = request.headers.get('Authorization');
    const record: RecordedRequest = {
      method: request.method,
      url,
      user: '*',
      authorization,
      userAgent: request.headers.get('User-Agent') ?? '',
    };
    this.requests.push(record);
    if (this.down) return new Response('Bad gateway', { status: 502 });
    try {
      const user = this.#authenticate(authorization);
      record.user = user?.username ?? '*';
      const text = request.method === 'GET' || request.method === 'DELETE' ? '' : await request.text();
      if (text && request.headers.get('Content-Type')?.includes('json')) record.body = JSON.parse(text);
      return this.#route(request.method, url, user, text);
    } catch (error) {
      if (error instanceof NtfyException) return error.toResponse();
      if (error instanceof SyntaxError)
        return new NtfyException(400, 40024, 'invalid request: JSON body invalid').toResponse();
      throw error;
    }
  }

  #authenticate(header: string | null): MockUser | undefined {
    if (!header) return undefined;
    const [scheme, value = ''] = header.split(' ', 2);
    if (scheme?.toLowerCase() === 'bearer') {
      const user = this.#tokens.get(value);
      if (!user) throw unauthorized();
      return user;
    }
    if (scheme?.toLowerCase() === 'basic') {
      const decoded = new TextDecoder().decode(Uint8Array.from(atob(value), (c) => c.charCodeAt(0)));
      const at = decoded.indexOf(':');
      const [name, password] = [decoded.slice(0, at), decoded.slice(at + 1)];
      if (name === '') {
        const user = this.#tokens.get(password);
        if (!user) throw unauthorized();
        return user;
      }
      const user = this.#users.find((u) => u.username === name && u.password === password);
      if (!user) throw unauthorized();
      return user;
    }
    throw unauthorized();
  }

  #permission(user: MockUser | undefined, topic: string): Permission | undefined {
    const name = user?.username;
    const rule = ACCESS.find(
      (r) =>
        (r.user === '*' || r.user === name) &&
        (r.topic.endsWith('*') ? topic.startsWith(r.topic.slice(0, -1)) : r.topic === topic),
    );
    return rule?.permission;
  }

  #can(user: MockUser | undefined, topic: string, want: 'read' | 'write'): void {
    const permission = this.#permission(user, topic);
    const ok = permission === 'rw' || (want === 'read' ? permission === 'ro' : permission === 'wo');
    if (!ok) throw forbidden();
  }

  #route(method: string, url: URL, user: MockUser | undefined, text: string): Response {
    const path = url.pathname;
    if (method === 'GET' && path === '/v1/health') return Response.json({ healthy: true, role: 'active' });
    if (method === 'GET' && path === '/v1/config') return Response.json(CONFIG);
    if (method === 'GET' && path === '/v1/account') return Response.json(this.#account(user));
    if (method === 'POST' && path === '/v1/account/token') return this.#createToken(user, text);
    if ((method === 'POST' || method === 'PUT') && path === '/')
      return this.#publish(user, JSON.parse(text) as PublishBody);

    const parts = path.split('/').filter(Boolean);
    if (method === 'GET' && parts.length === 2 && parts[1] === 'json')
      return this.#poll(user, String(parts[0]), url.searchParams);
    if (method === 'PUT' && parts.length === 3 && (parts[2] === 'clear' || parts[2] === 'read'))
      return this.#mark(user, String(parts[0]), String(parts[1]), 'message_clear');
    if (method === 'DELETE' && parts.length === 2)
      return this.#mark(user, String(parts[0]), String(parts[1]), 'message_delete');
    return Response.json({ code: 40401, http: 404, error: 'page not found' }, { status: 404 });
  }

  #account(user: MockUser | undefined) {
    const stats = { messages: this.writes.filter((r) => r.user === (user?.username ?? '*')).length };
    if (!user) return { username: '*', role: 'anonymous', limits: { ...LIMITS, basis: 'ip' }, stats };
    return {
      username: user.username,
      role: 'user',
      sync_topic: `st_${user.username}SYNC`,
      tokens: [...this.#tokens]
        .filter(([, u]) => u === user)
        .map(([token]) => ({ token, label: 'web', last_access: 1 })),
      phone_numbers: ['+48123456789'],
      emails: [{ address: `${user.username}@example.com`, primary: true }],
      ...(user.tier && { tier: user.tier }),
      subscriptions: user.subscriptions,
      reservations: user.reservations,
      limits: LIMITS,
      stats,
    };
  }

  #createToken(user: MockUser | undefined, text: string): Response {
    if (!user) throw unauthorized();
    const { label } = JSON.parse(text || '{}') as { label?: string };
    const token = `tk_${user.username}${'n'.repeat(28 - user.username.length)}${String(this.#tokens.size).padStart(2, '0')}`;
    this.#tokens.set(token, user);
    return Response.json({ token, label, last_access: this.now(), last_origin: '203.0.113.1' });
  }

  #publish(user: MockUser | undefined, body: PublishBody): Response {
    const topic = body.topic ?? '';
    if (!TOPIC.test(topic)) throw badTopic();
    this.#can(user, topic, 'write');
    const priority = body.priority === undefined ? undefined : Number(body.priority);
    if (priority !== undefined && !(Number.isInteger(priority) && priority >= 1 && priority <= 5))
      throw new NtfyException(
        400,
        40007,
        'invalid priority parameter',
        'https://ntfy.sh/docs/publish/#message-priority',
      );
    if (body.email !== undefined && !CONFIG.enable_emails)
      throw new NtfyException(400, 40001, 'e-mail notifications are not enabled');
    const actions = body.actions ?? [];
    if (actions.length > 3)
      throw new NtfyException(400, 40018, 'invalid request: actions invalid; too many actions');

    let time = this.now();
    if (body.delay !== undefined) time = this.#deliveryTime(body.delay);
    const id = newId();
    const sequence = body.sequence_id === '' ? undefined : body.sequence_id;
    // Publishing over a scheduled message with the same sequence id replaces it.
    if (sequence) {
      const events = this.topics.get(topic) ?? [];
      this.topics.set(
        topic,
        events.filter((e) => !(e.sequence_id === sequence && e.time > this.now())),
      );
    }
    const event: StoredEvent = {
      id,
      time,
      expires: time + CACHE_SECONDS,
      event: 'message',
      topic,
      ...(sequence && { sequence_id: sequence }),
      ...(body.title !== undefined && { title: body.title }),
      // ntfy stores an empty message as `triggered`.
      message: body.message === undefined || body.message === '' ? 'triggered' : body.message,
      ...(priority !== undefined && priority !== 3 && { priority }),
      ...(body.tags?.length && { tags: body.tags }),
      ...(body.click !== undefined && { click: body.click }),
      ...(body.icon !== undefined && { icon: body.icon }),
      ...(actions.length > 0 && { actions: actions.map((a, i) => ({ id: `a${i}`, ...a })) }),
      ...(body.attach !== undefined && {
        attachment: { name: body.filename ?? body.attach.split('/').pop() ?? 'file', url: body.attach },
      }),
      ...(body.markdown === true && { content_type: 'text/markdown' }),
    };
    this.#append(event);
    return Response.json(event);
  }

  #deliveryTime(delay: string): number {
    const now = this.now();
    const duration = /^(\d+)\s*(s|m|min|h|d|days?)$/.exec(delay);
    let at: number;
    if (duration) {
      const unit = { s: 1, m: 60, min: 60, h: 3600, d: 86400, day: 86400, days: 86400 }[duration[2] as 's'];
      at = now + Number(duration[1]) * unit;
    } else if (/^\d{10}$/.test(delay)) at = Number(delay);
    else
      throw new NtfyException(
        400,
        40004,
        'invalid delay parameter: unable to parse delay',
        'https://ntfy.sh/docs/publish/#scheduled-delivery',
      );
    if (at - now < MIN_DELAY)
      throw new NtfyException(
        400,
        40005,
        'invalid delay parameter: too small, please refer to the docs',
        'https://ntfy.sh/docs/publish/#scheduled-delivery',
      );
    if (at - now > MAX_DELAY)
      throw new NtfyException(
        400,
        40006,
        'invalid delay parameter: too large, please refer to the docs',
        'https://ntfy.sh/docs/publish/#scheduled-delivery',
      );
    return at;
  }

  #mark(
    user: MockUser | undefined,
    topic: string,
    sequence: string,
    event: 'message_clear' | 'message_delete',
  ): Response {
    if (!TOPIC.test(topic) || !TOPIC.test(sequence)) throw badTopic();
    this.#can(user, topic, 'write');
    // Deleting a scheduled message cancels it.
    if (event === 'message_delete') {
      const events = this.topics.get(topic) ?? [];
      this.topics.set(
        topic,
        events.filter((e) => !(e.sequence_id === sequence && e.time > this.now())),
      );
    }
    const stored: StoredEvent = {
      id: newId(),
      sequence_id: sequence,
      time: this.now(),
      expires: this.now() + CACHE_SECONDS,
      event,
      topic,
    };
    this.#append(stored);
    return Response.json(stored);
  }

  #poll(user: MockUser | undefined, topic: string, query: URLSearchParams): Response {
    if (!TOPIC.test(topic)) throw badTopic();
    this.#can(user, topic, 'read');
    if (query.get('poll') !== '1') throw new Error('The Worker must poll, never hold a subscription open');
    const since = query.get('since') ?? 'all';
    const scheduled = query.get('scheduled') === '1' || query.get('sched') === '1';
    const priorities = query
      .get('priority')
      ?.split(',')
      .map((p) => PRIORITIES[p] ?? Number(p));
    const tags = query.get('tags')?.split(',');

    let events = (this.topics.get(topic) ?? []).filter((e) => scheduled || e.time <= this.now());
    if (since === 'latest') events = events.slice(-1);
    else if (since !== 'all') {
      const duration = /^(\d+)(s|m|h|d)$/.exec(since);
      if (duration) {
        const seconds = Number(duration[1]) * { s: 1, m: 60, h: 3600, d: 86400 }[duration[2] as 's'];
        events = events.filter((e) => e.time >= this.now() - seconds);
      } else if (/^\d+$/.test(since)) events = events.filter((e) => e.time >= Number(since));
      else {
        const at = events.findIndex((e) => e.id === since);
        if (at < 0 && !/^[A-Za-z0-9]{12}$/.test(since))
          throw new NtfyException(
            400,
            40008,
            'invalid since parameter',
            'https://ntfy.sh/docs/subscribe/api/#fetch-cached-messages',
          );
        events = at < 0 ? events : events.slice(at + 1);
      }
    }
    if (priorities)
      events = events.filter((e) => e.event !== 'message' || priorities.includes(e.priority ?? 3));
    if (tags) events = events.filter((e) => e.event !== 'message' || tags.every((t) => e.tags?.includes(t)));
    return new Response(events.map((e) => `${JSON.stringify(e)}\n`).join(''), {
      headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' },
    });
  }

  #append(event: StoredEvent): void {
    const events = this.topics.get(event.topic) ?? [];
    events.push(event);
    this.topics.set(event.topic, events);
  }
}

/**
 * Everything the Worker can reach. A request to any host that is not a registered ntfy server is recorded as
 * `stray` and fails, so tests can prove the Worker never contacts hosts it should not.
 */
export class MockNetwork {
  readonly servers: MockNtfy[];
  readonly stray: URL[] = [];
  /** The Worker's default ntfy server. */
  readonly ntfy: MockNtfy;
  /** A second, self-hosted server, which callers may select when the Worker allows it. */
  readonly other: MockNtfy;

  constructor(ntfy: MockNtfy, other: MockNtfy) {
    this.ntfy = ntfy;
    this.other = other;
    this.servers = [ntfy, other];
  }

  reset(): void {
    this.stray.length = 0;
    for (const server of this.servers) server.reset();
  }

  /** Pass this as the Worker's outbound service. */
  readonly fetch = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const server = this.servers.find((s) => s.owns(url));
    if (server) return server.handle(request);
    this.stray.push(url);
    return new Response('Unknown host', { status: 502 });
  };
}

/** The two mock servers (the default and a self-hosted one) and the network between them, freshly made. */
export function mockServers(): { ntfy: MockNtfy; other: MockNtfy; network: MockNetwork } {
  const ntfy = new MockNtfy({ url: SERVER_URL, users: [ALICE, BOB] });
  const other = new MockNtfy({ url: OTHER_SERVER_URL, users: [CAROL] });
  return { ntfy, other, network: new MockNetwork(ntfy, other) };
}
