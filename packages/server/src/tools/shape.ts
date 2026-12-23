import { isoAt } from '@mcp-commons/worker';

import type { NtfyEvent } from '../ntfy/types.ts';

/** Priority names, by ntfy's numbers (1-5); 3 is the default and is left out of results. */
export const PRIORITY_NAMES = ['min', 'low', 'default', 'high', 'max'] as const;
export type PriorityName = (typeof PRIORITY_NAMES)[number];

export const priorityNumber = (name: PriorityName): number => PRIORITY_NAMES.indexOf(name) + 1;

const priorityName = (n: number | undefined): PriorityName | undefined =>
  n === undefined || n === 3 ? undefined : PRIORITY_NAMES[n - 1];

/** The fields of a message a reader needs; the topic is left out, since the caller named it. */
export function pickEvent(event: NtfyEvent): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: event.id,
    time: isoAt(event.time, 'UTC'),
    event: event.event,
    sequence_id: event.sequence_id === event.id ? undefined : event.sequence_id,
    title: event.title,
    message: event.message,
    priority: priorityName(event.priority),
    tags: event.tags,
    markdown: event.content_type === 'text/markdown' ? true : undefined,
    click: event.click,
    icon: event.icon,
    actions: event.actions,
    attachment: event.attachment && {
      name: event.attachment.name,
      url: event.attachment.url,
      type: event.attachment.type,
      size: event.attachment.size,
    },
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

/** Account fields a model may see. Tokens, the sync topic, phone numbers, e-mails and billing are never shown. */
export function pickAccount(account: unknown): Record<string, unknown> {
  const a = (account ?? {}) as Record<string, unknown>;
  const list = (value: unknown) => (Array.isArray(value) ? (value as Record<string, unknown>[]) : []);
  const anonymous = a.role === 'anonymous' || a.username === '*';
  return {
    signed_in: !anonymous,
    ...(anonymous ? {} : { username: a.username, role: a.role }),
    ...(a.tier ? { tier: a.tier } : {}),
    subscriptions: list(a.subscriptions).map((s) => ({
      topic: s.topic,
      server: s.base_url,
      ...(typeof s.display_name === 'string' && s.display_name ? { name: s.display_name } : {}),
    })),
    reservations: list(a.reservations).map((r) => ({ topic: r.topic, everyone: r.everyone })),
    limits: a.limits,
    usage_today: a.stats,
  };
}

/** What the server allows and offers, from `/v1/config`; the web push key and hashes are left out. */
export function pickServerConfig(config: unknown): Record<string, unknown> {
  const c = (config ?? {}) as Record<string, unknown>;
  const keys = [
    'enable_login',
    'require_login',
    'enable_signup',
    'enable_reservations',
    'enable_emails',
    'enable_calls',
    'disallowed_topics',
  ];
  return Object.fromEntries(keys.filter((k) => k in c).map((k) => [k, c[k]]));
}
