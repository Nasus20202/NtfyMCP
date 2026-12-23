import { registerTools as sharedRegisterTools, type ToolErrors } from '@mcp-commons/worker';
import type { McpServer } from '@modelcontextprotocol/server';

import { NtfyError, NtfyTransportError } from '../ntfy/errors.ts';
import { inputFor, type ToolContext } from './define.ts';
import { toolsFor } from './definitions.ts';

/** How the shared registry recognises ntfy's errors, for the logs and for what the model is told. */
export const errors: ToolErrors = {
  kind: (error) => {
    if (error instanceof NtfyError) return String(error.code || error.status);
    if (error instanceof NtfyTransportError) return 'transport';
    return 'internal';
  },
  isReportable: (error): error is Error => error instanceof NtfyError || error instanceof NtfyTransportError,
};

/** Registers the caller's tools on `server`; each call acts as `context.client`'s token owner. */
export function registerTools(server: McpServer, context: ToolContext): void {
  const bound = context.topic !== undefined;
  sharedRegisterTools<unknown>(server, context, toolsFor(bound), errors, {
    inputFor: (tool) => inputFor(tool as unknown as Parameters<typeof inputFor>[0], bound),
    // Every tool talks to the user's ntfy server, and published notifications reach other people's devices.
    annotationsFor: (tool) => ({
      readOnlyHint: tool.kind.readOnly,
      destructiveHint: tool.kind.destructive,
      idempotentHint: tool.kind.idempotent,
      openWorldHint: !tool.kind.readOnly,
    }),
  });
}
