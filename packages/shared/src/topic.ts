import { MCP_PATH } from './constants.ts';
import { normalizeServer } from './server.ts';

/** What ntfy accepts as a topic name: letters, digits, `-` and `_`, at most 64 characters. */
export const TOPIC_PATTERN = /^[-_A-Za-z0-9]{1,64}$/;

export const isTopic = (value: string): boolean => TOPIC_PATTERN.test(value);

/** Text the user typed that is not a topic or a topic URL. The message is safe to show. */
export class TopicError extends Error {
  override name = 'TopicError';
}

/** A topic on a server: what an anonymous endpoint is bound to. */
export interface TopicRef {
  server: string;
  topic: string;
}

/**
 * Reads a topic name (`alerts`) or a topic URL (`https://ntfy.example.com/alerts`, or without the scheme), as the
 * ntfy apps show them. A bare name is on `defaultServer`. Throws TopicError for anything else.
 */
export function parseTopicInput(input: string, defaultServer: string): TopicRef {
  const text = input.trim();
  if (isTopic(text)) return { server: normalizeServer(defaultServer), topic: text };
  // Browsers' URL parsers differ on spaces in a host; neither a name nor a URL has any.
  if (/\s/.test(text)) throw new TopicError('That is not a topic name or a topic URL.');
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw new TopicError('That is not a topic name or a topic URL.');
  }
  const topic = url.pathname.replace(/^\/+|\/+$/g, '');
  if (!isTopic(topic) || url.search || url.hash || url.username || url.password)
    throw new TopicError('A topic URL looks like https://ntfy.sh/mytopic.');
  return { server: url.origin, topic };
}

/**
 * The anonymous MCP endpoint for one topic: `/mcp/<topic>` on the default server, `/mcp/<host>/<topic>` on another
 * (always https there, since a path segment carries no scheme).
 */
export function topicEndpointPath({ server, topic }: TopicRef, defaultServer: string): string {
  if (normalizeServer(server) === normalizeServer(defaultServer)) return `${MCP_PATH}/${topic}`;
  return `${MCP_PATH}/${new URL(server).host}/${topic}`;
}

/** `/mcp/<topic>` or `/mcp/<host>/<topic>`. */
const TOPIC_PATH = new RegExp(`^${MCP_PATH}/(?:([^/]+)/)?([-_A-Za-z0-9]{1,64})$`);

/** The inverse of `topicEndpointPath`: what an anonymous endpoint path names, or undefined if it names nothing. */
export function topicFromPath(path: string, defaultServer: string): TopicRef | undefined {
  const match = TOPIC_PATH.exec(path);
  if (!match) return undefined;
  const [, host, topic] = match;
  return { server: host ? `https://${host}` : normalizeServer(defaultServer), topic: String(topic) };
}
