# AGENTS.md

Stateless MCP server for ntfy on Cloudflare Workers, plus a Svelte setup page. A sister project of
[MoodleMCP](https://github.com/Nasus20202/MoodleMCP), with the same structure. See [README.md](README.md) for what it
does and how to run and deploy it. This file is what you need to change it safely.

## Layout

pnpm workspaces, TypeScript throughout (Node and pnpm versions are pinned in `.node-version` and `packageManager`).

- `packages/shared`: types and pure logic used by both sides (API bodies, header names, topic names and topic
  endpoint paths). Consumed as source, no build step.
- `packages/server`: the Worker. Entry `src/worker.ts`; Hono app in `app.ts`; MCP endpoint `mcp.ts`; `ntfy/` client;
  `tools/`; `oauth/` and `routes/oauth.ts` (delegating to `@mcp-commons/worker`). `routes/mcp.ts` serves `/mcp`
  (account, authenticated) and `/mcp/<topic>`, `/mcp/<host>/<topic>` (bound to one topic, no account).
- `packages/web`: Svelte 5 + Tailwind 4, built by Vite into `packages/web/dist` and served as static assets, sharing
  UI components and helpers from `@mcp-commons/web`. Besides the setup page it holds the OAuth consent screen at
  `/connect` (`/oauth/authorize` redirects there; `/oauth/request` and `POST /oauth/authorize` are its JSON backend).
  `public/_headers` gives it a no-framing CSP.
- `packages/e2e`: end-to-end tests (using `@mcp-commons/e2e`). They run the bundled Worker in workerd (Miniflare) with the outbound network
  replaced by mock ntfy servers (`src/mock/ntfy.ts`, faithful to ntfy 2.38: its error codes, access rules, the JSON
  stream of a poll, updates and deletes as appended events); `src/worker.ts` boots it, `src/world.ts` is the
  per-suite setup. Browser tests (Playwright, `src/browser/*.spec.ts`, `pnpm test:browser`) drive the built setup
  page and consent page against the same stack. Client tests (`src/clients/*.client.test.ts`, `pnpm test:clients`, a
  CI job per CLI) run the real Claude Code, Codex and opencode CLIs against the Worker, with the token configured,
  through OAuth (the real consent page in Chromium; Claude Code's sign-in is driven through its terminal UI by
  `claude-login.py`, which needs python3) and on a topic endpoint. Scenario tests (`src/scenarios/*.scenario.test.ts`,
  `pnpm test:scenarios`, needs Docker) run the Worker against the official ntfy image
  (`src/ntfy/docker-compose.yaml`, users, tokens and access rules provisioned there). Each scenario uses fresh topic
  names (`scenario.topic('alice')`), so files may share the container. What a tool answers in the mock suite is kept
  as files, `src/expected/tools/<tool>.json`: after changing a tool, run with `UPDATE_EXPECTED=1` and read the diff.
- `wrangler.jsonc`: `/mcp`, `/mcp/*`, `/api/*`, `/oauth/*` and `/.well-known/*` run the Worker first; everything else
  is an asset.

## Commands

```sh
pnpm check           # ESLint + Prettier + typecheck + unit tests (100% coverage) + e2e: run before finishing any change
pnpm format          # eslint --fix and prettier --write
pnpm test:coverage   # the unit tests alone, with the coverage report (coverage/index.html)
pnpm test:browser    # Playwright; not part of check
pnpm test:clients    # real coding-agent CLIs against the Worker; not part of check
pnpm test:scenarios  # scenarios against a real ntfy in Docker; not part of check
pnpm types           # regenerate packages/server/worker-configuration.d.ts after editing wrangler.jsonc
pnpm run deploy      # not `pnpm deploy`, which is a different built-in command
```

## Rules that matter

- **Only the calls `NtfyClient` knows.** Every request to ntfy goes through `NtfyClient` (`ntfy/client.ts`):
  publish (JSON to the root), poll (`/<topic>/json?poll=1`, never a held-open subscription), clear, delete, and
  reading `/v1/account`, `/v1/health` and `/v1/config`. The one other path is `createAccessToken`, used only by
  `/api/exchange`. Nothing changes the account, its tokens, reservations or users. Topics and sequence ids are
  checked against ntfy's pattern before they go into a path (the security e2e test asserts every request's shape).
- **Mark what tools do.** Each tool has a `kind` (`Kind.Read`, `Send`, `Change`, `Remove` in `tools/define.ts`) that
  becomes its MCP annotations and the setup page's badge. Clients ask before running tools that are not read-only.
- **Never log or return secrets.** Tokens, passwords, OAuth codes and sealed values must not appear in logs, errors or
  responses. Topics are secrets too (on ntfy.sh a topic's name is its only protection): never log a topic or message
  text, and log a topic endpoint's path as `/mcp/<topic>` (`pathOf` in `http/errors.ts`). Users are identified in logs
  only by `ip` and `tokenId` (`http/client-info.ts`). Log outcomes and sizes (`op`, `ok`, `bytes`, `chars`, `ms`, an
  ntfy error code), never URLs with paths or query strings. The one exception is `server`, the validated ntfy origin.
- **Account data is trimmed.** `get_account` (`pickAccount` in `tools/shape.ts`) never returns tokens, the sync
  topic, phone numbers, e-mail addresses or billing.
- **Server policy is a security boundary.** `X-Ntfy-URL`, a topic endpoint's host and the consent form's server are
  caller-controlled; `ServerPolicy` keeps the Worker from becoming an open proxy. Apply it to any new code path that
  contacts a caller-supplied server. Redirects from ntfy are never followed (`ntfy/http.ts`).
- **Stateless.** No user-dependent module state, no storage bindings. A fresh MCP server is built per request. OAuth
  follows the same rule: `oauth/sealer.ts` seals client ids, codes, access and refresh tokens (AES-GCM, key from
  `OAUTH_SECRET`), and the access token carries the ntfy token and server. Redirect URIs live inside the sealed
  client id and are matched exactly; never redirect to an unvalidated URI.
- **Retry only what cannot have arrived.** `send` (`ntfy/http.ts`) repeats a request once on Cloudflare's 522,
  which means the connection was never made. Never retry anything else: a publish that reached ntfy would be sent
  twice.
- **Call `fetch` as a plain function.** On Workers, `this.fetchImpl(...)` throws "Illegal invocation" (regression
  test in `ntfy/client.test.ts`).
- **Types live in their own files** (`packages/shared/src/api.ts`, `packages/web/src/lib/types/`). API shapes are
  defined once in `shared` and used by server and web.

## Adding a tool

1. Add a name to `ToolName` (`tools/names.ts`).
2. If it needs a new ntfy call, add a method to `NtfyClient`, keeping the rules above.
3. Add a `defineTool({...})` entry in `tools/definitions.ts`: zod input schema (without `topic`; set `topical: true`
   for tools that act on a topic, and it is added on `/mcp` and bound on topic endpoints), a `kind`, and `run`. A tool
   that needs an account (like `get_account`) goes in `ACCOUNT_TOOLS`, so topic endpoints leave it out.
4. Add tests to `app.test.ts` for the mapping to ntfy and the result. Unit coverage must stay at 100%.
5. Teach the mock ntfy the call if it is new (`packages/e2e/src/mock/ntfy.ts`, faithful to the real server), add a
   row to `CASES` in `tools.e2e.test.ts` (that suite fails if a tool has no row) and run with `UPDATE_EXPECTED=1`.
   Add a step to `CASES` in `clients.client.test.ts` and a scenario against the real server.

Write the description for the model: say what the tool does and returns, when to prefer a sibling tool, and which
tool an argument comes from (`describe()` on the argument repeats it).

## Client tests

The client matrix is the most fragile suite, because it drives real CLIs that change often (Renovate bumps them
weekly). Known adjustments, in `src/clients/`:

- Codex asks before running a tool that is not read-only, and `codex exec` cannot ask, so the driver sets
  `mcp_servers.ntfy.default_tools_approval_mode="approve"`.
- opencode's `mcp auth` starts a background service on a fixed port, which an opencode already running on the machine
  holds; the driver writes a free port to the isolated `service.json` first.
- Claude Code's sign-in is driven through its terminal UI (`claude-login.py`), which waits for the prompt's footer.
  Its wording changes between versions and with notices; when the login fails with "the UI never became ready", read
  the screen in the error and add what the footer says now to `wait_for`.

When a new CLI version breaks a row, fix the driver, not the server, unless the server breaks the MCP spec.

## CI, previews and Renovate

- `ci.yml` runs on pull requests and is reused by `deploy.yml` for `main`. The jobs `Lint, typecheck, test, build`,
  `Browser tests (Playwright)`, `Client compatibility (claude|codex|opencode)` and `Scenarios (real ntfy in Docker)`
  are required by the `default` ruleset; a renamed job must be renamed there too.
- `preview.yml` deploys `wrangler preview --name pr-<n>` with the `previews` block of `wrangler.jsonc` (a Preview
  inherits nothing from production, so vars are repeated there) and its own `PREVIEW_OAUTH_SECRET`.
- Every dependency is pinned and Renovate keeps it current: npm packages, Actions (by commit), `.node-version`,
  `packageManager`, the ntfy image (tag and digest) and the CLIs in `ci.yml` (`# renovate:` comments). Pin anything
  new the same way so Renovate sees it.

## Conventions

- Strict TypeScript with `erasableSyntaxOnly`: no enums, namespaces or constructor parameter properties; use
  `as const` objects with a matching type. Import local files with the `.ts` extension. Zod is imported as `zod/v4`.
- Interfaces, not type aliases, for object shapes (an ESLint rule).
- Style is enforced by ESLint (type-aware) and Prettier (shared via `@mcp-commons/config` alongside `tsconfig.base.json`); run `pnpm format` instead of fixing it by hand. `no-console`
  is an error; the logger is the one place that may use the console.
- Keep Svelte components thin: logic goes in `packages/web/src/lib` (or `shared`) where it is unit tested and counted
  in coverage.
- Tests sit next to the code (`*.test.ts`). Use `fakeNtfy` from `server/src/test-utils.ts` instead of the network, and
  `server/src/app-test-utils.ts` to drive the whole app (`rpc`, `callTool`). Code that cannot be reached (a guard of
  a library contract) is marked with a `v8 ignore` comment saying why; prefer removing it.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org): `type(scope): summary`, imperative,
  lowercase. One logical change per commit.

## Dependencies

- Pin exact versions; Renovate does the updates. Do not loosen ranges or hand-bump versions.
- Keep the `typescript` and `@typescript/native` aliases in the root `package.json` as they are: tools need the first,
  `tsc` comes from the second.
- A package that needs a build script must be approved in `allowBuilds` in `pnpm-workspace.yaml`.
- The ntfy image in `src/ntfy/docker-compose.yaml` is pinned by tag and digest (Renovate updates both); when it
  changes, check the mock still matches.
