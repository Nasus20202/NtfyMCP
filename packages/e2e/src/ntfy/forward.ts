import type { Outbound } from '@mcp-commons/e2e';

/** One request the Worker sent to the container. */
export interface Forwarded {
  method: string;
  path: string;
  authorization: string | null;
}

/**
 * The Worker's outbound network when ntfy is a container: requests for `server` go to the container's loopback
 * port over plain http. Any other host is recorded as `stray` and refused, as in the mock network.
 */
export class ContainerNetwork implements Outbound {
  readonly requests: Forwarded[] = [];
  readonly stray: URL[] = [];
  readonly #server: URL;
  readonly #port: number;

  constructor(server: string, port: number) {
    this.#server = new URL(server);
    this.#port = port;
  }

  reset(): void {
    this.requests.length = 0;
    this.stray.length = 0;
  }

  readonly fetch = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (url.host !== this.#server.host) {
      this.stray.push(url);
      return new Response('Unknown host', { status: 502 });
    }
    this.requests.push({
      method: request.method,
      path: url.pathname,
      authorization: request.headers.get('Authorization'),
    });
    const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
    const upstream = await fetch(`http://127.0.0.1:${this.#port}${url.pathname}${url.search}`, {
      method: request.method,
      headers: request.headers,
      redirect: 'manual',
      ...(hasBody && { body: await request.arrayBuffer() }),
    });
    const headers = new Headers(upstream.headers);
    // The body is read whole and its encoding already undone: drop the headers describing it.
    headers.delete('content-encoding');
    headers.delete('content-length');
    return new Response(await upstream.arrayBuffer(), { status: upstream.status, headers });
  };
}
