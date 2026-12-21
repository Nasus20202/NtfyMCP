/** One button of a notification, as ntfy's JSON publishing takes it. */
export interface PublishAction {
  action: 'view' | 'http' | 'broadcast' | 'copy';
  label: string;
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  intent?: string;
  extras?: Record<string, string>;
  value?: string;
  clear?: boolean;
}

/** The body of ntfy's "publish as JSON" (POST to the server root). */
export interface PublishBody {
  topic: string;
  message?: string;
  title?: string;
  priority?: number;
  tags?: string[];
  markdown?: boolean;
  click?: string;
  icon?: string;
  attach?: string;
  filename?: string;
  actions?: PublishAction[];
  delay?: string;
  timezone?: string;
  email?: string;
  sequence_id?: string;
  cache?: 'no';
}

/** The query of a poll (`GET /<topic>/json?poll=1&…`); see ntfy's subscribe API. */
export interface PollQuery {
  since?: string | undefined;
  scheduled?: '1' | undefined;
  priority?: string | undefined;
  tags?: string | undefined;
  title?: string | undefined;
  message?: string | undefined;
  id?: string | undefined;
}

export const NtfyEventType = {
  Message: 'message',
  Clear: 'message_clear',
  Delete: 'message_delete',
} as const;

/** One line of ntfy's JSON stream: a message, or an event about one. */
export interface NtfyEvent {
  id: string;
  time: number;
  expires?: number;
  event: string;
  topic: string;
  sequence_id?: string;
  title?: string;
  message?: string;
  priority?: number;
  tags?: string[];
  click?: string;
  icon?: string;
  actions?: unknown[];
  attachment?: { name?: string; url?: string; type?: string; size?: number; expires?: number };
  content_type?: string;
}
