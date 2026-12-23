import { type AppConfig as SharedConfig, configLoader } from '@mcp-commons/worker';

/** Default ntfy server. */
export const DEFAULT_NTFY_URL = 'https://ntfy.sh';

export { ANY_HOST } from '@mcp-commons/worker';

/** The Worker's settings: the shared ones, with ntfy's name for the default server. */
export interface AppConfig extends Omit<SharedConfig, 'apiUrl' | 'allowInsecureApis'> {
  /** Default ntfy server; callers may pick another with the server header. */
  ntfyUrl: string;
  /** Permit http and non-public hosts. For tests and local development only. */
  allowInsecureServers: boolean;
}

const load = configLoader({
  apiUrlVar: 'NTFY_URL',
  defaultApiUrl: DEFAULT_NTFY_URL,
  allowedHostsVar: 'ALLOWED_NTFY_HOSTS',
});

/** Reads and validates the Worker's environment bindings. Throws with a readable message when invalid. */
export function loadConfig(env: Env | Record<string, string | undefined>): AppConfig {
  const { apiUrl, allowInsecureApis, ...rest } = load(env as Record<string, string | undefined>);
  return { ...rest, ntfyUrl: apiUrl, allowInsecureServers: allowInsecureApis };
}
