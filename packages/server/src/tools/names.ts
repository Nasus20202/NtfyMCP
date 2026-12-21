/** Identifies an MCP tool. These are the names agents see. */
export const ToolName = {
  PublishNotification: 'publish_notification',
  UpdateNotification: 'update_notification',
  ClearNotification: 'clear_notification',
  DeleteNotification: 'delete_notification',
  PollMessages: 'poll_messages',
  GetAccount: 'get_account',
  GetServerInfo: 'get_server_info',
} as const;
export type ToolName = (typeof ToolName)[keyof typeof ToolName];
