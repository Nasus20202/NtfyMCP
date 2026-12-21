import { TOPIC_PATTERN } from '@ntfy-mcp/shared';
import * as z from 'zod/v4';

import { NtfyEventType, type PublishAction, type PublishBody } from '../ntfy/types.ts';
import { defineTool, Kind, type ToolDefinition } from './define.ts';
import { ToolName } from './names.ts';
import { pickAccount, pickEvent, pickServerConfig, PRIORITY_NAMES, priorityNumber } from './shape.ts';

const httpUrl = z.url({ protocol: /^https?$/ });

const sequenceId = z
  .string()
  .regex(TOPIC_PATTERN, 'A sequence id is 1-64 letters, digits, "-" or "_"')
  .describe(
    'Sequence id of the notification: the `sequence_id` given when it was published, or else its `id` (from ' +
      'publish_notification or poll_messages).',
  );

const priority = z
  .enum(PRIORITY_NAMES)
  .describe(
    '`max` (long vibration, pop-up; for urgent things only), `high`, `default`, `low` (no sound) or `min` (silent, ' +
      'folded away)',
  );

const action = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('view'),
    label: z.string().min(1),
    url: z.string().min(1).describe('website or app link to open'),
    clear: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('http'),
    label: z.string().min(1),
    url: httpUrl.describe('address the device sends the request to'),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional().describe('default POST'),
    headers: z.record(z.string(), z.string()).optional(),
    body: z.string().optional(),
    clear: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('copy'),
    label: z.string().min(1),
    value: z.string().min(1).describe('text copied to the clipboard'),
    clear: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('broadcast'),
    label: z.string().min(1),
    intent: z.string().optional().describe('Android intent; default io.heckel.ntfy.USER_ACTION'),
    extras: z.record(z.string(), z.string()).optional(),
    clear: z.boolean().optional(),
  }),
]);

/** What a notification says and does. Everything but the text is optional. */
const content = {
  message: z
    .string()
    .min(1)
    .max(4096)
    .describe(
      'The text of the notification (up to 4,096 bytes; ntfy turns anything longer into an attachment).',
    ),
  title: z.string().max(250).optional().describe('Title; without one, apps show the topic name.'),
  priority: priority.optional(),
  tags: z
    .array(z.string().min(1).max(64))
    .max(10)
    .optional()
    .describe(
      'Tags. One that is an emoji short code (`warning`, `white_check_mark`, `rotating_light`, `tada`, `skull`) is ' +
        'shown as that emoji before the title; others are listed under the notification.',
    ),
  markdown: z.boolean().optional().describe('Render `message` as Markdown (in the web app and on Android).'),
  click: z.string().min(1).optional().describe('Link opened when the notification is tapped.'),
  icon: httpUrl.optional().describe('URL of a JPEG or PNG shown as the notification icon (Android).'),
  attach: httpUrl.optional().describe('URL of a file to attach; images are shown in the notification.'),
  filename: z.string().max(200).optional().describe('Name shown for `attach`.'),
  actions: z.array(action).max(3).optional().describe('Up to three buttons.'),
};

const publishInput = z.object({
  ...content,
  delay: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .describe(
      'Deliver later, between 10 seconds and 3 days from now: a duration (`30m`, `2h`, `1 day`), a Unix ' +
        'timestamp, an ISO time, or `tomorrow, 10am`. Cancel it with delete_notification.',
    ),
  timezone: z
    .string()
    .max(64)
    .optional()
    .describe('IANA time zone for a `delay` like `10am` (`Europe/Warsaw`).'),
  email: z
    .email()
    .optional()
    .describe('Also send it to this e-mail address (only if the user asks; ntfy.sh allows a few a day).'),
  sequence_id: sequenceId
    .optional()
    .describe('An id of your choice, to update, clear or delete this notification later by it.'),
});

/** ntfy's JSON body for a publish: the arguments as given, with the priority as a number and nothing unset. */
function publishBody(topic: string, input: z.output<typeof publishInput>): PublishBody {
  const { priority: name, actions, ...rest } = input;
  const body = {
    topic,
    ...rest,
    priority: name && priorityNumber(name),
    actions: actions as PublishAction[] | undefined,
  };
  return Object.fromEntries(
    Object.entries(body).filter(([, v]) => v !== undefined),
  ) as unknown as PublishBody;
}

const SENT_NOTE =
  'Delivered to the topic: everyone subscribed to it gets it now (or at `scheduled_for`). Keep `sequence_id` to ' +
  'update, clear or delete it.';

const sent = (event: ReturnType<typeof pickEvent>, scheduledFor?: number) => ({
  ...event,
  sequence_id: event.sequence_id ?? event.id,
  ...(scheduledFor && { scheduled_for: scheduledFor }),
  note: SENT_NOTE,
});

const DEFAULT_POLL_LIMIT = 50;
const MAX_POLL_LIMIT = 500;

export const TOOLS: ToolDefinition[] = [
  defineTool({
    name: ToolName.PublishNotification,
    description:
      'Send a push notification to a topic: everyone subscribed to it (in the ntfy app on a phone, desktop or the ' +
      'web) gets it at once, or later with `delay`. Returns the stored message with its `id`; pass a ' +
      '`sequence_id` (or use the returned one) to update_notification, clear_notification or ' +
      'delete_notification later. Send only what the user asked for.',
    kind: Kind.Send,
    topical: true,
    input: publishInput,
    async run({ client, topic }, input) {
      const event = await client.publish(publishBody(topic, input));
      const now = Math.floor(Date.now() / 1000);
      return sent(pickEvent(event), input.delay && event.time > now ? event.time : undefined);
    },
  }),
  defineTool({
    name: ToolName.UpdateNotification,
    description:
      'Replace a notification already sent (or still scheduled) with new text and settings: devices show the new ' +
      'one in its place, as for a progress update. It is a new message with the same `sequence_id`; give every ' +
      'field again, since nothing is kept from the old one.',
    kind: Kind.Change,
    topical: true,
    input: z.object({ sequence_id: sequenceId, ...content }),
    async run({ client, topic }, input) {
      return sent(pickEvent(await client.publish(publishBody(topic, input))));
    },
  }),
  defineTool({
    name: ToolName.ClearNotification,
    description:
      'Mark a notification as read and dismiss it from the notification drawer of every subscribed device. The ' +
      'message stays in the app; use delete_notification to remove it.',
    kind: Kind.Change,
    topical: true,
    input: z.object({ sequence_id: sequenceId }),
    async run({ client, topic }, { sequence_id }) {
      return { ...pickEvent(await client.clear(topic, sequence_id)), note: 'Cleared on every device.' };
    },
  }),
  defineTool({
    name: ToolName.DeleteNotification,
    description:
      'Delete a notification from every subscribed device, or cancel one scheduled with `delay` before it is ' +
      'sent. Cannot be undone. The server keeps a record of the deletion until its cache expires.',
    kind: Kind.Remove,
    topical: true,
    input: z.object({ sequence_id: sequenceId }),
    async run({ client, topic }, { sequence_id }) {
      return { ...pickEvent(await client.delete(topic, sequence_id)), note: 'Deleted on every device.' };
    },
  }),
  defineTool({
    name: ToolName.PollMessages,
    description:
      'Read the messages of a topic that the server still has (ntfy.sh keeps them 12 hours), newest last. Each has ' +
      'an `id`, `time` and the text; `sequence_id` is shown when it differs from `id`. Events of `message_clear` ' +
      'and `message_delete` say a notification was later cleared or deleted. Use it to see what was sent, or to ' +
      'read replies and alerts other programs publish.',
    kind: Kind.Read,
    topical: true,
    input: z.object({
      since: z
        .string()
        .regex(/^[\w\- :,]{1,64}$/)
        .optional()
        .describe(
          'Only newer than this: a duration (`10m`, `2h`), a Unix timestamp, a message `id` (the last one you ' +
            'saw), or `latest` for the newest only. Default: all that is cached.',
        ),
      scheduled: z
        .boolean()
        .optional()
        .describe('Also list notifications scheduled with `delay` and not yet sent.'),
      priority: z.array(priority).max(5).optional().describe('Only these priorities.'),
      tags: z
        .array(z.string().min(1).max(64))
        .max(10)
        .optional()
        .describe('Only messages that have all these tags.'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(MAX_POLL_LIMIT)
        .default(DEFAULT_POLL_LIMIT)
        .describe('At most this many, the newest.'),
    }),
    async run({ client, topic }, input) {
      const events = await client.poll(topic, {
        since: input.since ?? 'all',
        scheduled: input.scheduled ? '1' : undefined,
        priority: input.priority?.join(','),
        tags: input.tags?.join(','),
      });
      const relevant = events.filter((e) => Object.values(NtfyEventType).includes(e.event as never));
      const shown = relevant.slice(-input.limit);
      return {
        count: shown.length,
        ...(relevant.length > shown.length && { more: relevant.length - shown.length }),
        messages: shown.map(pickEvent),
      };
    },
  }),
  defineTool({
    name: ToolName.GetAccount,
    description:
      'Show who is signed in to ntfy: the topics they subscribed to in the web app (with their server) and the ' +
      'ones they reserved, which only they can use, plus their limits and how much of them was used today ' +
      '(messages, e-mails, attachments). Use it to find which topic to send to.',
    kind: Kind.Read,
    topical: false,
    input: z.object({}),
    async run({ client }) {
      return pickAccount(await client.account());
    },
  }),
  defineTool({
    name: ToolName.GetServerInfo,
    description:
      'Check that the ntfy server is up, and what it allows: whether accounts, sign-up, reserved topics, e-mail ' +
      'and phone calls are enabled, and which topic names are taken by the server itself.',
    kind: Kind.Read,
    topical: false,
    input: z.object({}),
    async run({ client }) {
      const [health, config] = await Promise.all([client.health(), client.config()]);
      return { server: client.baseUrl, health, ...pickServerConfig(config) };
    },
  }),
];

/** Tools that make no sense on a topic endpoint, which has no account. */
export const ACCOUNT_TOOLS: readonly ToolName[] = [ToolName.GetAccount];

/** The tools offered to a caller: all of them, or on a topic endpoint those that need no account. */
export const toolsFor = (bound: boolean): ToolDefinition[] =>
  bound ? TOOLS.filter((tool) => !ACCOUNT_TOOLS.includes(tool.name)) : TOOLS;
