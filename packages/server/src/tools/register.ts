import type { McpServer } from '@modelcontextprotocol/server';

import { NtfyError, NtfyTransportError } from '../ntfy/errors.ts';
import { inputFor, type ToolContent, type ToolContext, type ToolDefinition } from './define.ts';
import { toolsFor } from './definitions.ts';

/** A tool call slower than this is logged as a warning. */
const SLOW_MS = 5000;

export const annotationsOf = (tool: ToolDefinition) => ({
  readOnlyHint: tool.kind.readOnly,
  destructiveHint: tool.kind.destructive,
  idempotentHint: tool.kind.idempotent,
  // Every tool talks to the user's ntfy server, and published notifications reach other people's devices.
  openWorldHint: !tool.kind.readOnly,
});

/** Registers the caller's tools on `server`; each call acts as `context.client`'s token owner. */
export function registerTools(server: McpServer, context: ToolContext): void {
  for (const tool of toolsFor(context.topic !== undefined)) {
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: inputFor(tool, context.topic !== undefined),
        annotations: annotationsOf(tool),
      },
      (args) => runTool(tool, context, args),
    );
  }
}

/** A short, non-sensitive label for why a tool failed, for the logs. */
function failureKind(error: unknown): string {
  if (error instanceof NtfyError) return String(error.code || error.status);
  if (error instanceof NtfyTransportError) return 'transport';
  return 'internal';
}

const sizeOf = (content: ToolContent[]): number => content.reduce((sum, block) => sum + block.text.length, 0);

async function runTool(tool: ToolDefinition, context: ToolContext, args: unknown) {
  const { logger } = context;
  const started = Date.now();
  try {
    const content = await tool.execute(context, args);
    const ms = Date.now() - started;
    const fields = { tool: tool.name, ok: true, chars: sizeOf(content), ms };
    if (ms >= SLOW_MS) logger.warn(`tool ${tool.name} ok but slow ${ms}ms`, fields);
    else logger.info(`tool ${tool.name} ok ${ms}ms`, fields);
    return { content };
  } catch (error) {
    const kind = failureKind(error);
    const ms = Date.now() - started;
    logger.info(`tool ${tool.name} failed (${kind}) ${ms}ms`, {
      tool: tool.name,
      ok: false,
      error: kind,
      ms,
    });
    // Errors from ntfy are meaningful to the model; anything else is a bug we must not leak.
    if (error instanceof NtfyError || error instanceof NtfyTransportError) {
      return { isError: true, content: [{ type: 'text' as const, text: error.message }] };
    }
    logger.error('tool failed unexpectedly', { tool: tool.name, error: String(error) });
    return { isError: true, content: [{ type: 'text' as const, text: 'Internal error' }] };
  }
}
