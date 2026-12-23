<script lang="ts">
  import AgentSetup from '@mcp-commons/web/components/AgentSetup.svelte';
  import Step from '@mcp-commons/web/components/Step.svelte';
  import ToolList from '@mcp-commons/web/components/ToolList.svelte';
  import { needsServerHeader, normalizeServer } from '@ntfy-mcp/shared';
  import { onMount } from 'svelte';

  import ConnectStep from '../components/ConnectStep.svelte';
  import PageLayout from '../components/PageLayout.svelte';
  import PublicServers from '../components/PublicServers.svelte';
  import TokenStep from '../components/TokenStep.svelte';
  import { fetchTools } from '../lib/api';
  import { loadDefaultServer, session } from '../lib/session.svelte';
  import { agentPrompt, snippetConfig } from '../lib/snippets';
  import { topicEndpoint } from '../lib/topic-endpoint';

  onMount(() => {
    loadDefaultServer().catch(() => {
      // the server field stays empty; the user can type their ntfy server's URL
    });
  });

  const server = $derived(
    needsServerHeader(session.server, session.defaultServer) ? normalizeServer(session.server) : undefined,
  );
  const topicPath = $derived(topicEndpoint(session.topic, session.defaultServer)?.path);
  const prompt = $derived(
    session.mode === 'topic' ? agentPrompt({ path: topicPath ?? '/mcp/<topic>' }) : agentPrompt({ server }),
  );
</script>

<PageLayout>
  <Step n={1} title="Choose how to connect">
    <TokenStep />
    <details
      class="mt-6 rounded-xl border border-amber-300 bg-amber-50/50 p-4 dark:border-amber-900 dark:bg-amber-950/20"
      open
    >
      <summary class="cursor-pointer font-semibold">Limits, and other servers</summary>
      <div class="mt-3"><PublicServers /></div>
    </details>
  </Step>
  <Step n={2} title="Add it to your agent">
    <AgentSetup config={snippetConfig} {prompt} />
    <div class="my-8 flex items-center gap-3 text-xs tracking-wide text-slate-500 uppercase">
      <span class="h-px flex-1 bg-slate-200 dark:bg-slate-700"></span>
      or add it by hand
      <span class="h-px flex-1 bg-slate-200 dark:bg-slate-700"></span>
    </div>
    <ConnectStep />
  </Step>
  <Step n={3} title="What your agent can do"><ToolList {fetchTools} /></Step>
</PageLayout>
