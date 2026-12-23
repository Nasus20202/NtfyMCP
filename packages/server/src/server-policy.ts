import { ApiPolicy } from '@mcp-commons/worker';

import type { AppConfig } from './config.ts';

export { ANY_HOST, ApiNotAllowedError as ServerNotAllowedError } from '@mcp-commons/worker';

/**
 * Decides which ntfy servers a caller may point the Worker at. Without it, a caller-supplied URL
 * would turn the Worker into an open HTTP proxy. ntfy serves its API from the host root, so a path is refused.
 */
export class ServerPolicy extends ApiPolicy {
  constructor(config: Pick<AppConfig, 'ntfyUrl' | 'allowedHosts' | 'allowInsecureServers'>) {
    super({
      apiUrl: config.ntfyUrl,
      allowedHosts: config.allowedHosts,
      allowInsecureApis: config.allowInsecureServers,
      label: 'ntfy server',
      originOnly: true,
    });
  }
}
