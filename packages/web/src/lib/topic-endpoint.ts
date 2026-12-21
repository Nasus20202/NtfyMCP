import { parseTopicInput, topicEndpointPath, type TopicError } from '@ntfy-mcp/shared';

import type { Session } from './types/session';

/** What the topic field turns into: the endpoint's path, or why there is none yet. */
export type TopicEndpoint = { path: string; error?: undefined } | { path?: undefined; error: string };

/** The topic endpoint for what the user typed; nothing (and no error) while the field is empty. */
export function topicEndpoint(input: string, defaultServer: string): TopicEndpoint | undefined {
  if (input.trim() === '') return undefined;
  try {
    return { path: topicEndpointPath(parseTopicInput(input, defaultServer), defaultServer) };
  } catch (e) {
    // parseTopicInput throws only TopicError.
    return { error: (e as TopicError).message };
  }
}

/**
 * Switches the session to another ntfy server: the server field in account mode, and in topic mode the topic URL,
 * keeping the topic name the user typed (or making one up).
 */
export function useServer(
  session: Pick<Session, 'mode' | 'server' | 'topic' | 'defaultServer'>,
  host: string,
): void {
  const server = `https://${host}`;
  session.server = server;
  if (session.mode !== 'topic') return;
  let name: string;
  try {
    name = parseTopicInput(session.topic, session.defaultServer).topic;
  } catch {
    name = randomTopic();
  }
  session.topic = `${server}/${name}`;
}

/** A hard-to-guess topic name, `<prefix>_<10 random letters and digits>`, as ntfy's docs advise for public servers. */
export function randomTopic(prefix = 'mcp', random: (n: number) => Uint8Array = randomBytes): string {
  const alphabet = 'abcdefghijkmnopqrstuvwxyz23456789';
  const suffix = Array.from(random(10), (b) => alphabet[b % alphabet.length]).join('');
  return `${prefix}_${suffix}`;
}

const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** A count as people read it: `17,280`. */
export const formatCount = (n: number): string => n.toLocaleString('en-US');
