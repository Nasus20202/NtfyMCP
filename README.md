# ntfy-mcp

An [MCP](https://modelcontextprotocol.io) server for [ntfy](https://ntfy.sh), running on Cloudflare Workers. It lets
an AI agent send push notifications to your phone and desktop, and read what arrives on a topic. It is stateless:
every request carries the user's own ntfy access token (or none, for public topics), and nothing is stored.

It defaults to [ntfy.sh](https://ntfy.sh) and works with any self-hosted ntfy server. The setup page served at `/`
explains how to get a token and connect an agent. A public deployment runs at
[ntfymcp.nasus.dev](https://ntfymcp.nasus.dev).

## Connect an agent

There are three ways in.

**Header.** Add a remote MCP server (Streamable HTTP) at `https://<your-host>/mcp` and send
`Authorization: Bearer <token>` (or `X-Ntfy-Token: <token>`), where the token is an ntfy access token (`tk_…`). Create
one in the ntfy web app under Account → Access tokens, or on the setup page with your username and password. To use a
server other than the default, also send `X-Ntfy-URL: https://<ntfy-server>`.

```sh
claude mcp add --transport http ntfy https://<your-host>/mcp --header "Authorization: Bearer <token>"
```

**OAuth**, for clients that cannot send headers (ChatGPT, claude.ai connectors). Add just `https://<your-host>/mcp`.
The client opens a page on this server where you paste your access token (or leave it empty for public topics only)
and pick the server; the client then receives an encrypted access token that carries it. Needs `OAUTH_SECRET` (see
[Configuration](#configuration)); without it the OAuth routes are off.

**One topic, no account.** Add `https://<your-host>/mcp/<topic>` (or `https://<your-host>/mcp/<server host>/<topic>`
for another server) with no headers and no sign-in. Every tool acts on that topic and takes no `topic` argument. On
a public server anyone who knows a topic's name can use it, so pick one that is hard to guess (the setup page offers
a random one) and treat the URL like the topic. A token may still be sent, for topics the server protects.

## Tools

`GET /api/tools` lists them with their arguments and what they do. Tools that send or delete are marked as such
(MCP annotations), so clients can ask before running them.

| Tool                   | What it does                                                                                                                                    | ntfy API                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `publish_notification` | Send a notification: title, priority, tags (emojis), Markdown, click URL, icon, attachment URL, up to three buttons, delay, e-mail, sequence id | `POST /` (JSON)                |
| `update_notification`  | Replace a sent or scheduled notification, by sequence id                                                                                        | `POST /` with `sequence_id`    |
| `clear_notification`   | Mark it read and dismiss it on every device                                                                                                     | `PUT /<topic>/<seq>/clear`     |
| `delete_notification`  | Delete it from every device, or cancel it before a scheduled delivery                                                                           | `DELETE /<topic>/<seq>`        |
| `poll_messages`        | Read what the server still caches, filtered by time, id, priority or tags; scheduled ones on request                                            | `GET /<topic>/json?poll=1`     |
| `get_account`          | Who is signed in, subscribed and reserved topics, limits and today's usage (not on topic endpoints)                                             | `GET /v1/account`              |
| `get_server_info`      | Whether the server is up and what it allows                                                                                                     | `GET /v1/health`, `/v1/config` |

**What a tool returns.** Messages are shortened to what a reader needs: the topic is dropped (the caller named it),
priorities are names (`high`) and the default one is left out, `sequence_id` is shown only when it differs from
`id`. `get_account` never shows the account's tokens, sync topic, phone numbers, e-mail addresses or billing. Any
result over 80,000 characters is cut with a `truncated` marker that says how much there was.

## Configuration

Set `vars` in `wrangler.jsonc`, or in `.dev.vars` locally. `OAUTH_SECRET` is a secret, not a var.

| Variable             | Default           | Meaning                                                                                                |
| -------------------- | ----------------- | ------------------------------------------------------------------------------------------------------ |
| `NTFY_URL`           | `https://ntfy.sh` | default ntfy server                                                                                    |
| `ALLOWED_NTFY_HOSTS` | `*`               | hosts callers may pick, comma-separated; `*` is any public https host; empty is only `NTFY_URL`'s host |
| `LOG_LEVEL`          | `info`            | `debug` also logs successful ntfy calls                                                                |
| `OAUTH_SECRET`       | unset             | 32+ random characters (`openssl rand -hex 32`); enables OAuth. Keep it stable                          |

With `*`, anyone can use your deployment to reach any public ntfy server; restrict the list if you don't want that.
Private addresses (localhost, IP literals, `.local`, `.internal`) are refused either way.

Workers sometimes get Cloudflare's HTTP 522 (could not connect) on a first request to ntfy.sh; the Worker then tries
once more. The request never reached ntfy, so a notification is not sent twice.

ntfy.sh limits anonymous use **and free accounts** per IP address (250 messages a day); only paid plans are limited
per account. Every request from a Worker comes from Cloudflare's addresses, which are shared with everyone else's
Workers, so ntfy.sh's daily quota is often spent before your users send anything, and publishing fails with HTTP 429
even with a free account's token. The error tells the model so. Options: a paid ntfy.sh plan, your own ntfy server, or
a community server from [ntfy's list](https://docs.ntfy.sh/integrations/#alternative-ntfy-servers). These accepted
requests from a Worker in December 2026 (others on the list were down or refused Cloudflare's connections); they are
in `packages/shared/src/public-servers.ts`, and the setup page offers them:

| Server                | Hosted in     | Anonymous limit | Notes                                 |
| --------------------- | ------------- | --------------- | ------------------------------------- |
| `ntfy.tedomum.fr`     | France        | 17,280 a day    | fastest of the high-limit ones        |
| `ntfy.envs.net`       | Finland       | 17,280 a day    |                                       |
| `ntfy.4d2.org`        | United States | 17,280 a day    | accounts, reserved topics, 72 h cache |
| `notify.utilibre.org` | Germany       | 100 a day       | 1 h cache                             |

Their operators can read the messages, and nobody guarantees their uptime.

### OAuth tokens

Client ids, codes, access tokens and refresh tokens are all sealed (AES-256-GCM, key derived from `OAUTH_SECRET`), so
nothing is stored. The sealed payload holds the ntfy token (possibly empty) and server. Codes require PKCE (S256).

| Token         | Lifetime   |
| ------------- | ---------- |
| client id     | no expiry  |
| code          | 60 seconds |
| access token  | 12 hours   |
| refresh token | 90 days    |

A single OAuth token cannot be revoked (rotating `OAUTH_SECRET` signs everyone out), but deleting the ntfy access
token in the ntfy web app ends every grant that carries it.

### Logging

Logs are JSON lines (`wrangler tail`, or the dashboard), one per request. Each carries `ip` (Cloudflare's
`CF-Connecting-IP`) and `tokenId`, the first 12 hex characters of the SHA-256 of the credential, so you can follow one
user without seeing their token. Tokens, passwords, OAuth codes, topic names and message text are never logged; a
topic endpoint's path is logged as `/mcp/<topic>`. The IP address is personal data under GDPR, so mind your retention
settings.

## Development

Needs Node 26.11 or newer (see `.node-version`) and [pnpm](https://pnpm.io) (`corepack enable` picks the right version).

```sh
pnpm install
pnpm dev            # Worker on :8787 + Vite on :5173; open :5173
pnpm check          # ESLint, Prettier, typecheck, unit tests with 100% coverage, end-to-end tests
pnpm test:browser   # Playwright tests of the setup and OAuth pages
pnpm test:clients   # Claude Code, Codex and opencode against the Worker (needs those CLIs installed)
pnpm test:scenarios # scenarios against a real ntfy server in Docker
pnpm format         # fix what can be fixed
```

Code lives in `packages/`: `shared`, `server` (the Worker), `web` (the setup page) and `e2e`. Unit tests cover
`server`, `shared` and the setup page's logic, and must stay at 100% (`pnpm test:coverage`). The end-to-end tests run
the bundled Worker in workerd against a mock ntfy, so they need no network. The browser tests need Chromium: run
`pnpm --filter @ntfy-mcp/e2e exec playwright install chromium` once. The client tests run the real CLIs, which need
no login: a scripted model stands in for the provider (`packages/e2e/src/clients`). The scenario tests start the
official `binwiederhier/ntfy` image with users, tokens and access rules declared in its compose file. See
[AGENTS.md](AGENTS.md) for conventions and how to add a tool.

## Deploy

```sh
pnpm exec wrangler login
pnpm exec wrangler secret put OAUTH_SECRET
pnpm run deploy
```

`wrangler.jsonc` routes the Worker to `ntfymcp.nasus.dev`; change or remove `routes` for your own.

On GitHub, three workflows do this instead:

| Workflow      | When                       | What it does                                                                                                                           |
| ------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`      | every pull request         | lint, typecheck, unit tests (100% coverage), e2e, a dry-run build; browser tests; one job per agent CLI; scenarios against a real ntfy |
| `deploy.yml`  | every push to `main`       | runs `ci.yml`, then deploys to production                                                                                              |
| `preview.yml` | pull request opened/closed | deploys a Worker Preview at `https://pr-<n>-ntfy-mcp.<account>.workers.dev`, comments its URL, deletes it on close                     |

They need the repository secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `OAUTH_SECRET` and
`PREVIEW_OAUTH_SECRET` (a different value, so a preview cannot mint production tokens; generate both with
`openssl rand -hex 32`). Pull requests from forks get no secrets and no preview. `main` is protected by a ruleset:
changes land through pull requests (rebase or squash) once the CI jobs pass.

Dependencies are pinned to exact versions (npm packages, GitHub Actions by commit, the ntfy image by digest, and the
agent CLIs in `ci.yml` through `# renovate:` comments). [Renovate](https://docs.renovatebot.com) updates all of them
with the shared preset `github>Nasus20202/renovate`; `renovate.json` adds regenerating the Worker types when
wrangler changes and one weekly pull request for the agent CLIs.
