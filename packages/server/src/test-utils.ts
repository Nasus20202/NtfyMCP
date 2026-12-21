import type { AppConfig } from './config.ts';

/** A request the fake ntfy server received. */
export interface RecordedCall {
  method: string;
  url: URL;
  headers: Headers;
  /** The parsed JSON body, the raw text of any other body, or undefined without one. */
  body: unknown;
}

/** Returns the JSON body to answer with, or a ready Response. */
type Responder = (call: RecordedCall) => unknown;

/** A stand-in for an ntfy server's HTTP API. `respond` maps a call to a JSON body (or a ready Response). */
export function fakeNtfy(respond: Responder): { fetch: typeof fetch; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const raw = await request.text();
    let body: unknown = raw === '' ? undefined : raw;
    if (request.headers.get('Content-Type')?.includes('json')) body = JSON.parse(raw) as unknown;
    const call: RecordedCall = {
      method: request.method,
      url: new URL(request.url),
      headers: request.headers,
      body,
    };
    calls.push(call);
    const out = respond(call);
    return out instanceof Response ? out : Response.json(out);
  };
  return { fetch: fetchImpl, calls };
}

/** ntfy's JSON error body, with its status. */
export const ntfyError = (status: number, code: number, error: string): Response =>
  Response.json(
    { code, http: status, error, link: 'https://ntfy.sh/docs/publish/#authentication' },
    { status },
  );

/** A JSON stream body, one event per line, as a poll returns it. */
export const ndjson = (events: unknown[]): Response =>
  new Response(events.map((e) => `${JSON.stringify(e)}\n`).join(''), {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' },
  });

export const TEST_SERVER = 'https://ntfy.example.com';

export const testConfig = (overrides: Partial<AppConfig> = {}): AppConfig => ({
  ntfyUrl: TEST_SERVER,
  allowedHosts: [],
  allowInsecureServers: false,
  logLevel: 'error',
  ...overrides,
});
