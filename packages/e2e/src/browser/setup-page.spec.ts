import type { ToolsResponse } from '@ntfy-mcp/shared';
import type { Page } from '@playwright/test';

import { ALICE, BOB, OTHER_SERVER_URL, SERVER_URL } from '../mock/data.ts';
import { expect, test } from './fixtures.ts';

/** The page's clipboard, read in the browser (this package's types have no DOM). */
const readClipboard = (page: Page): Promise<string> =>
  page.evaluate(() =>
    (
      globalThis as unknown as { navigator: { clipboard: { readText(): Promise<string> } } }
    ).navigator.clipboard.readText(),
  );

const mcpCall = (name: string, args: Record<string, unknown> = {}) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name, arguments: args },
});

const MCP_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };

test.describe('setup page (no OAuth)', () => {
  test('shows the three steps with the default ntfy server filled in', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('ntfy MCP');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('ntfy MCP');
    await expect(page.getByRole('heading', { name: 'Choose how to connect' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Add it to your agent' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'What your agent can do' })).toBeVisible();
    await expect(page.getByLabel('ntfy server')).toHaveValue(SERVER_URL);
    await expect(page.locator('code', { hasText: '/mcp' }).first()).toHaveText(/\/mcp$/);
  });

  test('lists every tool with what it does, and expands them', async ({ page, request }) => {
    const { tools } = (await (await request.get('/api/tools')).json()) as ToolsResponse;
    await page.goto('/');
    await expect(page.getByText(`${tools.length} tools, loaded live from the server.`)).toBeVisible();
    await expect(page.locator('.tool-row')).toHaveCount(tools.length);
    const badge = (tool: string) =>
      page
        .locator('.tool-row')
        .filter({ has: page.getByRole('heading', { name: tool, exact: true }) })
        .locator('.badge');
    await expect(badge('delete_notification')).toHaveText('deletes');
    await expect(badge('publish_notification')).toHaveText('sends');
    await expect(badge('poll_messages')).toHaveText('read-only');

    await page.getByRole('button', { name: 'Expand all' }).click();
    await expect(page.locator('details.tool-row[open]')).toHaveCount(tools.length);
    await expect(page.getByText('min | low | default | high | max').first()).toBeVisible();
    await page.getByRole('button', { name: 'Collapse all' }).click();
    await expect(page.locator('details.tool-row[open]')).toHaveCount(0);
  });

  test('does not offer OAuth when the server has none', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Send a header' })).toBeVisible();
    await expect(page.getByText('Option A: sign in with OAuth')).toHaveCount(0);
  });

  test('builds the header from a pasted token, hidden until asked for', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('code', { hasText: 'Authorization: Bearer <' })).toBeVisible();
    await page.getByLabel('Access token').fill(ALICE.token);
    await expect(page.getByText('✓ Token ready')).toBeVisible();

    const header = page.locator('code', { hasText: 'Authorization: Bearer' });
    await expect(header).not.toContainText(ALICE.token);
    await page.getByRole('button', { name: 'Show' }).first().click();
    await expect(header).toContainText(`Authorization: Bearer ${ALICE.token}`);
  });

  test('creates a token with a username and password; the copied header works', async ({ page, stack }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'Sign in with a password' }).click();
    await page.getByLabel('Username').fill('bob');
    await page.getByLabel('Password').fill(BOB.password);
    await page.getByRole('button', { name: 'Create access token' }).click();
    await expect(page.getByText('✓ Token ready')).toBeVisible();
    await expect(page.getByLabel('Password')).toHaveValue('');

    await page.getByRole('button', { name: 'Copy value' }).first().click();
    const copied = await readClipboard(page);
    expect(copied).toMatch(/^Bearer tk_bob/);

    const response = await page.request.post('/mcp', {
      headers: { ...MCP_HEADERS, Authorization: copied },
      data: mcpCall('get_account'),
    });
    expect(await response.text()).toContain('\\"username\\":\\"bob\\"');
    expect(stack.network.ntfy.requests.at(-1)?.user).toBe('bob');
  });

  test('shows ntfy’s refusal of a wrong password', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'Sign in with a password' }).click();
    await page.getByLabel('Username').fill('bob');
    await page.getByLabel('Password').fill('wrong');
    await page.getByRole('button', { name: 'Create access token' }).click();
    await expect(page.getByRole('alert')).toContainText('unauthorized');
  });

  test('adds the server header only when the server differs from the default', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('X-Ntfy-URL:')).toHaveCount(0);
    await page.getByLabel('ntfy server').fill(OTHER_SERVER_URL);
    await expect(page.locator('code', { hasText: `X-Ntfy-URL: ${OTHER_SERVER_URL}` })).toBeVisible();
    await page.getByLabel('ntfy server').fill(SERVER_URL);
    await expect(page.getByText('X-Ntfy-URL:')).toHaveCount(0);
  });

  test('offers an agent prompt that links to llms.txt and never holds the token', async ({ page }) => {
    await page.goto('/');
    const prompt = page.locator('pre', { hasText: 'Set up the ntfy MCP server' });
    await expect(prompt).toContainText('/llms.txt');
    await page.getByLabel('Access token').fill(ALICE.token);
    await expect(prompt).not.toContainText(ALICE.token);
    const guide = await page.request.get('/llms.txt');
    expect(await guide.text()).toContain('# ntfy MCP');
  });

  test('gives a topic URL that works with no account and no headers', async ({ page, stack }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'One topic, no account' }).click();
    await page.getByLabel('Topic name or URL').fill('not a topic');
    await expect(page.getByRole('alert')).toContainText('not a topic name');

    await page.getByLabel('Topic name or URL').fill('public-browser');
    await expect(page.getByText('✓ Topic ready')).toBeVisible();
    const url = page.locator('code', { hasText: '/mcp/public-browser' });
    await expect(url).toHaveText(/\/mcp\/public-browser$/);
    await expect(page.locator('pre', { hasText: 'Set up the ntfy MCP server' })).toContainText(
      'needs no sign-in',
    );

    const endpoint = new URL((await url.textContent()) ?? '').pathname;
    const response = await page.request.post(endpoint, {
      headers: MCP_HEADERS,
      data: mcpCall('publish_notification', { message: 'from the browser test' }),
    });
    expect(response.status()).toBe(200);
    await response.text();
    expect(stack.network.ntfy.delivered('public-browser')).toEqual([
      expect.objectContaining({ message: 'from the browser test' }),
    ]);
  });

  test('suggests a random topic name, and accepts a topic URL on another server', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'One topic, no account' }).click();
    await page.getByRole('button', { name: 'Random name' }).click();
    await expect(page.getByLabel('Topic name or URL')).toHaveValue(/^mcp_[a-z2-9]{10}$/);
    await page.getByLabel('Topic name or URL').fill(`${OTHER_SERVER_URL}/public-home`);
    await expect(page.locator('code', { hasText: '/mcp/' })).toHaveText(
      new RegExp(`/mcp/${new URL(OTHER_SERVER_URL).host}/public-home$`),
    );
  });

  test('shows a not-found page for unknown paths', async ({ page }) => {
    await page.goto('/nowhere');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to setup' }).click();
    await expect(page.getByRole('heading', { name: 'Choose how to connect' })).toBeVisible();
  });
});

test.describe('public servers', () => {
  test('explains the per-IP limit and lists the servers, open by default', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('per IP address', { exact: true })).toBeVisible();
    await expect(page.getByText('daily message quota reached')).toBeVisible();
    for (const host of ['ntfy.sh', 'ntfy.tedomum.fr', 'ntfy.envs.net', 'ntfy.4d2.org', 'notify.utilibre.org'])
      await expect(page.getByRole('button', { name: `Use ${host}` })).toBeVisible();
    await expect(page.getByRole('row', { name: /ntfy\.tedomum\.fr/ })).toContainText('17,280');
  });

  test('can pick ntfy.sh too', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Use ntfy.sh' }).click();
    await expect(page.getByLabel('ntfy server')).toHaveValue('https://ntfy.sh');
  });

  test('one click moves the topic URL to a community server', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'One topic, no account' }).click();
    await page.getByLabel('Topic name or URL').fill('alerts_x7');
    await page.getByRole('button', { name: 'Use ntfy.envs.net' }).click();
    await expect(page.getByLabel('Topic name or URL')).toHaveValue('https://ntfy.envs.net/alerts_x7');
    await expect(page.locator('code', { hasText: '/mcp/ntfy.envs.net/alerts_x7' })).toBeVisible();
  });

  test('in account mode, it sets the server and adds the header', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Use ntfy.tedomum.fr' }).click();
    await expect(page.getByLabel('ntfy server')).toHaveValue('https://ntfy.tedomum.fr');
    await expect(page.locator('code', { hasText: 'X-Ntfy-URL: https://ntfy.tedomum.fr' })).toBeVisible();
  });
});
