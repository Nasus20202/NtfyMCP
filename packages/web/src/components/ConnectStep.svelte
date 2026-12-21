<script lang="ts">
  import { needsServerHeader, normalizeServer, SERVER_HEADER } from '@ntfy-mcp/shared';

  import { MASK, mcpEndpoint, TOKEN_PLACEHOLDER } from '../lib/constants';
  import { session } from '../lib/session.svelte';
  import { type ConnectionDetails, headerExamples, oauthExamples, topicExamples } from '../lib/snippets';
  import { topicEndpoint } from '../lib/topic-endpoint';
  import CopyButton from './CopyButton.svelte';
  import ExampleList from './ExampleList.svelte';

  let reveal = $state(false);

  const hasToken = $derived(session.token !== '');
  const server = $derived(
    needsServerHeader(session.server, session.defaultServer) ? normalizeServer(session.server) : undefined,
  );
  const details = (token: string): ConnectionDetails => ({ token, server });

  const realToken = $derived(session.token || TOKEN_PLACEHOLDER);
  const shownToken = $derived(hasToken && !reveal ? MASK : realToken);

  const topicPath = $derived(topicEndpoint(session.topic, session.defaultServer)?.path);
</script>

{#if session.mode === 'topic'}
  <p class="muted mb-4">
    Add a remote MCP server (Streamable HTTP) with this URL. It needs no sign-in and no headers, so it works
    with any client, ChatGPT and claude.ai connectors included.
  </p>
  {#if topicPath}
    <dl class="mb-5">
      <dt class="eyebrow mb-1">Server URL for this topic</dt>
      <dd class="flex items-center gap-2">
        <code class="value">{mcpEndpoint(topicPath)}</code>
        <CopyButton text={mcpEndpoint(topicPath)} />
      </dd>
    </dl>
    <details>
      <summary class="link cursor-pointer text-sm">Config examples</summary>
      <div class="mt-3"><ExampleList shown={topicExamples(topicPath)} /></div>
    </details>
    <p class="alert alert-note mt-5">
      🔒 The URL holds the topic name: share it only with whom you would tell the topic. If a topic is
      protected on your server, also send <code>Authorization: Bearer &lt;token&gt;</code>.
    </p>
  {:else}
    <p class="alert alert-note">Enter a topic in step 1 to get its URL.</p>
  {/if}
{:else}
  <p class="muted mb-4">
    Any agent or IDE that supports remote MCP servers (Streamable HTTP) will work. Add a server with the URL
    below, then authenticate in one of two ways.
  </p>

  <dl class="mb-5">
    <dt class="eyebrow mb-1">Server URL</dt>
    <dd class="flex items-center gap-2">
      <code class="value">{mcpEndpoint()}</code>
      <CopyButton text={mcpEndpoint()} />
    </dd>
  </dl>

  <div class="space-y-6">
    {#if session.oauth}
      <section>
        <h3 class="mb-1 font-semibold">Option A: sign in with OAuth</h3>
        <p class="muted">
          For clients that cannot send custom headers, such as ChatGPT or claude.ai connectors. Add the server
          URL only, with no header. When the client asks you to sign in, it opens a page on this server where
          you paste the token from step 1 (or leave it empty for public topics). Your assistant then receives
          an encrypted access token, valid for 12 hours and renewed automatically.
        </p>
        <p class="muted mt-2">
          If the client offers a choice, pick <strong>automatic (dynamic) client registration</strong>, or
          leave the OAuth client ID and secret empty. Do not enter your ntfy token there: it is only pasted on
          the sign-in page.
        </p>
        <p class="muted mt-2">On the sign-in page, enter:</p>
        <dl class="mt-2 space-y-3">
          {#if server}
            <div>
              <dt class="eyebrow mb-1">ntfy server (change it from the default)</dt>
              <dd class="flex items-center gap-2">
                <code class="value">{server}</code>
                <CopyButton text={server} label="Copy server" />
              </dd>
            </div>
          {/if}
          <div>
            <dt class="eyebrow mb-1">Access token</dt>
            <dd class="flex items-center gap-2">
              <code class="value">{shownToken}</code>
              {#if hasToken}
                <button type="button" class="btn btn-secondary" onclick={() => (reveal = !reveal)}>
                  {reveal ? 'Hide' : 'Show'}
                </button>
              {/if}
              <CopyButton text={realToken} label="Copy token" disabled={!hasToken} />
            </dd>
          </div>
        </dl>
        <details class="mt-3">
          <summary class="link cursor-pointer text-sm">Config examples</summary>
          <div class="mt-3"><ExampleList shown={oauthExamples()} /></div>
        </details>
      </section>
    {/if}

    <section>
      <h3 class="mb-2 font-semibold">{session.oauth ? 'Option B: send a header' : 'Send a header'}</h3>
      <p class="muted mb-3">Send the header{server ? 's' : ''} below with every request.</p>

      <dl class="space-y-3">
        <div>
          <dt class="eyebrow mb-1">Authorization header</dt>
          <dd class="flex items-center gap-2">
            <code class="value">Authorization: Bearer {shownToken}</code>
            {#if hasToken}
              <button type="button" class="btn btn-secondary" onclick={() => (reveal = !reveal)}>
                {reveal ? 'Hide' : 'Show'}
              </button>
            {/if}
            <CopyButton text={`Bearer ${realToken}`} label="Copy value" disabled={!hasToken} />
          </dd>
        </div>
        {#if server}
          <div>
            <dt class="eyebrow mb-1">ntfy server header</dt>
            <dd class="flex items-center gap-2">
              <code class="value">{SERVER_HEADER}: {server}</code>
              <CopyButton text={server} label="Copy value" />
            </dd>
          </div>
        {/if}
      </dl>

      <details class="mt-3">
        <summary class="link cursor-pointer text-sm">Config examples</summary>
        <div class="mt-3">
          <ExampleList
            shown={headerExamples(details(shownToken))}
            copy={headerExamples(details(realToken))}
            copyDisabled={!hasToken}
          />
        </div>
      </details>

      <p class="alert alert-note mt-5">
        🔒 Treat the token like a password. To revoke it, delete it under <em>Account → Access tokens</em> in the
        ntfy web app.
      </p>
    </section>
  </div>
{/if}
