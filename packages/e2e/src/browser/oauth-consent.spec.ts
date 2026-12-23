import { createHash } from 'node:crypto';

import type { Page } from '@playwright/test';

import { McpClient } from '@mcp-commons/e2e';
import { ALICE, CAROL, OTHER_SERVER_URL, SERVER_URL } from '../mock/data.ts';
import { expect, test } from './fixtures.ts';
import type { Stack } from '@mcp-commons/e2e';

import type { MockNetwork } from '../mock/ntfy.ts';

const VERIFIER = 'b'.repeat(64);
/** Where the connector would receive the code: a loopback address, which OAuth allows over plain http. */
const CALLBACK_PATH = '/connector/callback';

test.use({ oauth: true });

/** Registers a client and opens its authorization request in the browser. */
async function startAuthorization(page: Page, stack: Stack<MockNetwork>) {
  const redirectUri = `${stack.url}${CALLBACK_PATH}`;
  const registered = await page.request.post('/oauth/register', {
    data: { redirect_uris: [redirectUri], client_name: 'Browser test' },
  });
  const { client_id } = (await registered.json()) as { client_id: string };
  const params = new URLSearchParams({
    response_type: 'code',
    client_id,
    redirect_uri: redirectUri,
    code_challenge: createHash('sha256').update(VERIFIER).digest('base64url'),
    code_challenge_method: 'S256',
    state: 'browser-state',
  });
  await page.goto(`/oauth/authorize?${params.toString()}`);
  return { clientId: client_id, redirectUri };
}

/** Lets the consent page send the browser back, then trades the code for tokens as the connector would. */
async function finish(page: Page, clientId: string, redirectUri: string) {
  await page.waitForURL(`**${CALLBACK_PATH}?*`);
  const url = new URL(page.url());
  expect(url.searchParams.get('state')).toBe('browser-state');
  const res = await page.request.post('/oauth/token', {
    form: {
      grant_type: 'authorization_code',
      code: url.searchParams.get('code') ?? '',
      redirect_uri: redirectUri,
      code_verifier: VERIFIER,
      client_id: clientId,
    },
  });
  return ((await res.json()) as { access_token: string }).access_token;
}

test('a user pastes a token on the consent page and the connector gets working tokens', async ({
  page,
  stack,
}) => {
  const { clientId, redirectUri } = await startAuthorization(page, stack);
  await expect(page).toHaveTitle(/ntfy MCP/);
  await expect(page.getByText('127.0.0.1').first()).toBeVisible();
  await expect(page.getByLabel('ntfy server')).toHaveValue(SERVER_URL);
  await expect(page.getByRole('link', { name: 'Open your ntfy account' })).toHaveAttribute(
    'href',
    `${SERVER_URL}/account`,
  );

  await page.getByLabel('Access token (optional)').fill(ALICE.token);
  await page.getByRole('button', { name: 'Allow access' }).click();
  const access = await finish(page, clientId, redirectUri);
  expect(await McpClient.bearer(stack.worker, access).json('get_account')).toMatchObject({
    username: 'alice',
  });
});

test('allows anonymous access when the token is left empty', async ({ page, stack }) => {
  const { clientId, redirectUri } = await startAuthorization(page, stack);
  await page.getByRole('button', { name: 'Allow access' }).click();
  const access = await finish(page, clientId, redirectUri);
  expect(await McpClient.bearer(stack.worker, access).json('get_account')).toMatchObject({
    signed_in: false,
  });
});

test('signs in to a self-hosted server', async ({ page, stack }) => {
  const { clientId, redirectUri } = await startAuthorization(page, stack);
  await page.getByLabel('ntfy server').fill(OTHER_SERVER_URL);
  await page.getByLabel('Access token (optional)').fill(CAROL.token);
  await page.getByRole('button', { name: 'Allow access' }).click();
  const access = await finish(page, clientId, redirectUri);
  expect(await McpClient.bearer(stack.worker, access).json('get_account')).toMatchObject({
    username: 'carol',
  });
});

test('asks again when ntfy rejects the token', async ({ page, stack }) => {
  await startAuthorization(page, stack);
  await page.getByLabel('Access token (optional)').fill('tk_wrong');
  await page.getByRole('button', { name: 'Allow access' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'ntfy rejected this access token. Check it and the server.',
  );
  await expect(page.getByRole('button', { name: 'Allow access' })).toBeEnabled();
});

test('explains an invalid request instead of showing the form', async ({ page }) => {
  await page.goto('/connect?client_id=nope');
  await expect(page.getByRole('heading', { name: 'Cannot connect' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Invalid authorization request');
});

test('is not indexed and cannot be framed', async ({ page, stack }) => {
  await startAuthorization(page, stack);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  const res = await page.request.get('/connect');
  expect(res.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
});

test('the setup page leads with OAuth when the server offers it', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Option A: sign in with OAuth' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Option B: send a header' })).toBeVisible();
});
