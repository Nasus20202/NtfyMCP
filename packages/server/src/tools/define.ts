import { TOPIC_PATTERN } from '@ntfy-mcp/shared';
import * as z from 'zod/v4';

import type { Logger } from '../logger.ts';
import type { NtfyClient } from '../ntfy/client.ts';
import type { ToolName } from './names.ts';

/** One block of a tool result, as MCP clients receive it. */
export interface ToolContent {
  type: 'text';
  text: string;
}

/** What a tool run may use: the caller's ntfy client, a logger already tagged with the caller, and its bound topic. */
export interface ToolContext {
  client: NtfyClient;
  logger: Logger;
  /** Set on a topic endpoint: tools act on it and take no `topic` argument. */
  topic?: string | undefined;
}

/** How a tool behaves, as MCP annotations tell clients (which ask before running a tool that writes). */
export interface ToolKind {
  readOnly: boolean;
  destructive: boolean;
  idempotent: boolean;
}

export const Kind = {
  Read: { readOnly: true, destructive: false, idempotent: true },
  /** Sends something new: running it twice sends it twice. */
  Send: { readOnly: false, destructive: false, idempotent: false },
  /** Changes something in a way that running it again changes nothing more. */
  Change: { readOnly: false, destructive: false, idempotent: true },
  /** Removes something for good. */
  Remove: { readOnly: false, destructive: true, idempotent: true },
} as const satisfies Record<string, ToolKind>;

export const topicArgument = z
  .string()
  .regex(TOPIC_PATTERN, 'A topic is 1-64 letters, digits, "-" or "_"')
  .describe(
    'ntfy topic name (letters, digits, `-`, `_`; up to 64), without the server. Use one the user named, or one ' +
      'listed by get_account.',
  );

/** A tool: validated input in, content blocks out. */
export interface ToolDefinition {
  readonly name: ToolName;
  readonly description: string;
  readonly kind: ToolKind;
  /** The input as on `/mcp`; on a topic endpoint, the same without `topic`. */
  readonly input: z.ZodObject;
  /** Whether the tool acts on a topic (and so takes `topic`, unless the endpoint is bound to one). */
  readonly topical: boolean;
  /** Validates `rawInput` and runs the tool. Throws on invalid input or ntfy errors. */
  execute(context: ToolContext, rawInput: unknown): Promise<ToolContent[]>;
}

interface ToolSpec<Schema extends z.ZodObject> {
  name: ToolName;
  description: string;
  kind: ToolKind;
  /** The arguments, without `topic`: that is added for topical tools. */
  input: Schema;
  /** Whether the tool acts on a topic. */
  topical: boolean;
  run(context: ToolContext & { topic: string }, input: z.output<Schema>): Promise<unknown>;
}

/** The input schema a client sees: with `topic` first for a topical tool, unless the endpoint is bound to one. */
export function inputFor(tool: Pick<ToolDefinition, 'input' | 'topical'>, bound: boolean): z.ZodObject {
  return tool.topical && bound ? tool.input.omit({ topic: true }) : tool.input;
}

export function defineTool<Schema extends z.ZodObject>(spec: ToolSpec<Schema>): ToolDefinition {
  const input = spec.topical ? z.object({ topic: topicArgument }).extend(spec.input.shape) : spec.input;
  return {
    name: spec.name,
    description: spec.description,
    kind: spec.kind,
    input,
    topical: spec.topical,
    async execute(context, rawInput) {
      const parsed = inputFor({ input, topical: spec.topical }, context.topic !== undefined).parse(rawInput);
      const topic = context.topic ?? (parsed as { topic?: string }).topic ?? '';
      const result = await spec.run({ ...context, topic }, spec.input.parse(parsed));
      return [{ type: 'text', text: limitResult(JSON.stringify(result)) }];
    },
  };
}

/**
 * The most characters of JSON a tool returns. Clients cut a tool result at about 25,000 tokens (roughly 100,000
 * characters), and a cut they make leaves the model without a word about what is missing.
 */
export const MAX_RESULT_CHARS = 80_000;

/**
 * A result longer than {@link MAX_RESULT_CHARS}, cut there, saying so and how to ask for less. The cut text sits
 * inside a JSON string, where quotes and backslashes take two characters, so it is sized to fit once escaped.
 */
export function limitResult(text: string): string {
  if (text.length <= MAX_RESULT_CHARS) return text;
  const wrap = (shown: number) =>
    JSON.stringify({
      truncated: true,
      total_chars: text.length,
      shown_chars: shown,
      note:
        'This result is longer than a client can usually take, so only its beginning is shown (`partial`, cut ' +
        'mid-way). Ask for less: a smaller `limit`, a later `since`, or a filter.',
      partial: text.slice(0, shown),
    });
  let shown = MAX_RESULT_CHARS - 500;
  let out = wrap(shown);
  while (out.length > MAX_RESULT_CHARS) {
    shown -= out.length - MAX_RESULT_CHARS + 100;
    out = wrap(shown);
  }
  return out;
}
