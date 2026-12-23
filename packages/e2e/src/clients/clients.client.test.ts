import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import {
  authorizationUrl,
  type FakeModel,
  McpClient,
  run,
  type RunResult,
  type Stack,
  startFakeModel,
  startStack,
  type Step,
} from '@mcp-commons/e2e';

import { ALICE, SERVER_URL } from '../mock/data.ts';
import { mockServers } from '../mock/ntfy.ts';
import { type ClientDriver, DRIVERS, installed } from './drivers.ts';
import { approveAuthorization } from './oauth.ts';


/*
 * The verification matrix: each coding-agent CLI (rows) is pointed at the real Worker over HTTP: with the token in
 * its MCP configuration, through OAuth where the CLI can sign in without a terminal, and on a topic endpoint with no
 * credentials at all. A scripted model (see fake-model.ts) makes the CLI call the tools below, so no model account
 * or login is involved. Each tool is a column: did the call reach ntfy, and did the result come back to the model?
 */

interface ToolCase extends Step {
  /** The request the Worker must have made to ntfy, as `METHOD /path`. */
  ntfy: string;
  /** Text the model must get back. */
  returns: string;
  /** Left out on the topic endpoint, which has no account. */
  account?: true;
}

const TOPIC = 'alice-agent';

/** The same steps for every way in; on a topic endpoint the topic is the endpoint's, so the argument goes. */
const CASES: ToolCase[] = [
  { tool: 'get_server_info', args: {}, ntfy: 'GET /v1/health', returns: 'healthy' },
  { tool: 'get_account', args: {}, ntfy: 'GET /v1/account', returns: 'alice-alerts', account: true },
  {
    tool: 'publish_notification',
    args: { topic: TOPIC, message: 'Build passed', priority: 'high', sequence_id: 'build' },
    ntfy: 'POST /',
    returns: '"sequence_id":"build"',
  },
  {
    tool: 'update_notification',
    args: { topic: TOPIC, sequence_id: 'build', message: 'Build deployed' },
    ntfy: 'POST /',
    returns: 'Build deployed',
  },
  { tool: 'poll_messages', args: { topic: TOPIC }, ntfy: `GET /${TOPIC}/json`, returns: 'Build passed' },
  {
    tool: 'clear_notification',
    args: { topic: TOPIC, sequence_id: 'build' },
    ntfy: `PUT /${TOPIC}/build/clear`,
    returns: 'message_clear',
  },
  {
    tool: 'delete_notification',
    args: { topic: TOPIC, sequence_id: 'build' },
    ntfy: `DELETE /${TOPIC}/build`,
    returns: 'message_delete',
  },
];

const casesFor = (auth: Auth): ToolCase[] =>
  auth === 'topic'
    ? CASES.filter((c) => !c.account).map((c) => {
        const { topic: _topic, ...args } = c.args;
        return { ...c, args };
      })
    : CASES;

type Auth = 'token' | 'oauth' | 'topic';
const AUTH_LABEL: Record<Auth, string> = {
  token: 'token in the config',
  oauth: 'OAuth sign-in',
  topic: 'topic endpoint, no account',
};

/** `E2E_CLIENTS=codex,claude` runs only those rows (CI runs one per job, each with only its CLI installed). */
const SELECTED = process.env.E2E_CLIENTS?.split(',').map((name) => name.trim());

const MATRIX = DRIVERS.filter((driver) => !SELECTED || SELECTED.includes(driver.command)).flatMap((driver) =>
  (['token', 'oauth', 'topic'] as const)
    .filter((auth) => auth !== 'oauth' || driver.login)
    .map((auth) => ({ driver, auth, name: `${driver.name}, ${AUTH_LABEL[auth]}` })),
);

/** Set where the CLIs are meant to be installed (CI), so that a missing one fails instead of skipping. */
const REQUIRED = !!process.env.E2E_REQUIRE_CLIENTS;
const RUN_TIMEOUT_MS = 90_000;

const environment = (driver: ClientDriver, setup: Parameters<ClientDriver['env']>[0]) => ({
  PATH: process.env.PATH ?? '',
  ...driver.env(setup),
});

describe.each(MATRIX)('$name', ({ driver, auth }) => {
  const version = installed(driver.command);
  let stack: Stack<ReturnType<typeof mockServers>['network']>;
  let model: FakeModel;
  let result: RunResult;
  let signIn: RunResult | undefined;
  let home: string;
  /** What reached ntfy during the run. */
  let requests: { call: string; authorization: string | null }[];
  const cases = casesFor(auth);

  if (!version && REQUIRED) it('is installed', () => expect.fail(`${driver.command} is not on PATH`));

  describe.skipIf(!version)(`(${version})`, () => {
    beforeAll(
      async () => {
        home = mkdtempSync(join(tmpdir(), `mcp-client-${driver.command}-`));
        const cwd = join(home, 'work');
        mkdirSync(cwd);
        stack = await startStack({
          bundleDir: inject('bundleDir'),
          webDir: inject('webDir'),
          name: 'ntfy-mcp',
          network: () => mockServers().network,
          env: { NTFY_URL: SERVER_URL, ALLOWED_NTFY_HOSTS: '*' },
          oauth: true,
        });
        model = await startFakeModel(driver.invoker, cases);
        // On the topic endpoint, the token is still sent: the topic is Alice's, and protected.
        const setup = {
          modelUrl: model.url,
          mcpUrl: `${stack.url}/mcp${auth === 'topic' ? `/${TOPIC}` : ''}`,
          credential: auth === 'oauth' ? undefined : ALICE.token,
          home,
        };
        const env = environment(driver, setup);

        if (auth === 'oauth' && driver.login) {
          let approval: Promise<void> | undefined;
          signIn = await run(driver.login.command ?? driver.command, driver.login.args(setup), {
            env,
            cwd,
            timeoutMs: RUN_TIMEOUT_MS,
            openStdin: true,
            onOutput: (output) => {
              const url = authorizationUrl(output);
              if (url && !approval) approval = approveAuthorization(url);
            },
          });
          await approval;
          await driver.login.cleanup?.(setup);
          stack.network.reset();
        }

        result = await run(driver.command, driver.args(setup), { env, cwd, timeoutMs: RUN_TIMEOUT_MS });
        requests = stack.network.ntfy.requests.map((r) => ({
          call: `${r.method} ${r.url.pathname}`,
          authorization: r.authorization,
        }));
      },
      RUN_TIMEOUT_MS * 2 + 10_000,
    );

    afterAll(async () => {
      await model.stop();
      await stack.stop();
      if (!process.env.E2E_KEEP_HOME) rmSync(home, { recursive: true, force: true });
    });

    if (auth === 'oauth') {
      it('signs in through the consent flow', () => {
        const tail = `${signIn?.stdout.slice(-1500)}\n${signIn?.stderr.slice(-1500)}`;
        expect(signIn?.timedOut, tail).toBe(false);
        expect(signIn?.code, tail).toBe(0);
      });
    }

    it('runs the scripted session to the end', () => {
      const tail = `${result.stdout.slice(-1500)}\n${result.stderr.slice(-1500)}`;
      expect(result.timedOut, tail).toBe(false);
      expect(result.code, tail).toBe(0);
      expect(model.transcript.stuckOn, 'the client never offered this tool').toBeUndefined();
    });

    it.skipIf(!driver.listsAllTools)('is offered every tool the server has', async () => {
      const client =
        auth === 'topic'
          ? McpClient.topic(stack.worker, `/mcp/${TOPIC}`, { Authorization: `Bearer ${ALICE.token}` })
          : McpClient.bearer(stack.worker, ALICE.token);
      const served = (await client.listTools()).map((tool) => tool.name);
      expect(served.length).toBeGreaterThanOrEqual(cases.length);
      expect([...model.transcript.offered].sort()).toEqual(served.sort());
    });

    it('acts with the signed-in user’s ntfy token and no other', () => {
      expect(requests.length).toBeGreaterThan(0);
      for (const { authorization } of requests) expect(authorization).toBe(`Bearer ${ALICE.token}`);
    });

    describe.each(cases)('$tool', (step) => {
      it('reaches ntfy through the Worker', () => {
        expect(requests.map((r) => r.call)).toContain(step.ntfy);
      });

      it('returns the result to the model', () => {
        const output = model.transcript.outputs[cases.indexOf(step)];
        expect(output, 'the client never sent the tool result back').toBeDefined();
        expect(output?.text).toContain(step.returns);
      });
    });
  });
});
