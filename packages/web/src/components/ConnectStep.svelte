<script lang="ts">
  import Shared from '@mcp-commons/web/components/ConnectStep.svelte';
  import CopyButton from '@mcp-commons/web/components/CopyButton.svelte';
  import ExampleList from '@mcp-commons/web/components/ExampleList.svelte';
  import { needsServerHeader, normalizeServer } from '@ntfy-mcp/shared';

  import { mcpEndpoint, TOKEN_PLACEHOLDER } from '../lib/constants';
  import { session } from '../lib/session.svelte';
  import { snippetConfig, topicExamples } from '../lib/snippets';
  import { topicEndpoint } from '../lib/topic-endpoint';

  const server = $derived(
    needsServerHeader(session.server, session.defaultServer) ? normalizeServer(session.server) : undefined,
  );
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
  <Shared
    config={snippetConfig}
    credential={session.token}
    apiUrl={server}
    oauth={session.oauth}
    placeholder={TOKEN_PLACEHOLDER}
    labels={{
      oauthBody:
        'For clients that cannot send custom headers, such as ChatGPT or claude.ai connectors. Add the server URL only, with no header. When the client asks you to sign in, it opens a page on this server where you paste the token from step 1 (or leave it empty for public topics). Your assistant then receives an encrypted access token, valid for 12 hours and renewed automatically.',
      apiLabel: 'ntfy server (change it from the default)',
      credentialLabel: 'Access token',
      apiHeader: 'ntfy server header',
    }}
  >
    {#snippet note()}
      <p class="alert alert-note mt-5">
        🔒 Treat the token like a password. To revoke it, delete it under <em>Account → Access tokens</em> in the
        ntfy web app.
      </p>
    {/snippet}
  </Shared>
{/if}
