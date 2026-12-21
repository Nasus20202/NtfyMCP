import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** The address ntfy believes it has. The Worker is configured with it; the forwarder maps it to the container. */
export const SCENARIO_SERVER = 'https://ntfy.example.com';

const COMPOSE_FILE = fileURLToPath(new URL('./docker-compose.yaml', import.meta.url));
const LABEL = 'ntfy-mcp-e2e';

export interface RunningNtfy {
  /** Loopback port on which the container listens. */
  port: number;
  stop(): Promise<void>;
}

async function compose(project: string, ...args: string[]): Promise<string> {
  const { stdout } = await run('docker', ['compose', '-p', project, '-f', COMPOSE_FILE, ...args], {
    env: { ...process.env, SCENARIO_SERVER },
  });
  return stdout.trim();
}

/** Starts ntfy with `docker-compose.yaml` and waits until it answers. Takes a few seconds. */
export async function startNtfy(): Promise<RunningNtfy> {
  const project = `${LABEL}-${randomBytes(4).toString('hex')}`;
  const stop = async () => {
    await compose(project, 'down', '--volumes', '--remove-orphans', '--timeout', '5').catch(() => undefined);
  };
  try {
    await compose(project, 'up', '--detach', '--wait', '--wait-timeout', '120');
    const mapping = await compose(project, 'port', 'ntfy', '80');
    const port = Number(/:(\d+)$/m.exec(mapping)?.[1]);
    if (!port) throw new Error(`Cannot read the published port from "${mapping}"`);
    return { port, stop };
  } catch (error) {
    const logs = await compose(project, 'logs', '--tail', '60').catch(() => '');
    await stop();
    throw new Error(`Could not start ntfy: ${String(error)}\n${logs}`, { cause: error });
  }
}

/** Removes containers and networks that an interrupted run left behind. */
export async function removeLeftovers(): Promise<void> {
  const ids = async (...args: string[]) =>
    (await run('docker', [...args, '-q'])).stdout.split('\n').filter(Boolean);
  const containers = await ids('ps', '-a', '--filter', `name=${LABEL}-`);
  if (containers.length > 0) await run('docker', ['rm', '-f', '-v', ...containers]).catch(() => undefined);
  const networks = await ids('network', 'ls', '--filter', `name=${LABEL}-`);
  if (networks.length > 0) await run('docker', ['network', 'rm', ...networks]).catch(() => undefined);
}
