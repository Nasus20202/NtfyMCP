import { clientDrivers, installed } from '@mcp-commons/e2e';

export const DRIVERS = clientDrivers({ name: 'ntfy', credentialEnvVar: 'NTFY_TOKEN' });

export { installed };
export type { ClientDriver, ClientRun } from '@mcp-commons/e2e';
