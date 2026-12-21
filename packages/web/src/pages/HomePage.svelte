<script lang="ts">
  import { onMount } from 'svelte';

  import AgentSetup from '../components/AgentSetup.svelte';
  import ConnectStep from '../components/ConnectStep.svelte';
  import PageLayout from '../components/PageLayout.svelte';
  import PublicServers from '../components/PublicServers.svelte';
  import Step from '../components/Step.svelte';
  import TokenStep from '../components/TokenStep.svelte';
  import ToolList from '../components/ToolList.svelte';
  import { loadDefaultServer } from '../lib/session.svelte';

  onMount(() => {
    loadDefaultServer().catch(() => {
      // the server field stays empty; the user can type their ntfy server's URL
    });
  });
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
    <AgentSetup />
    <div class="my-8 flex items-center gap-3 text-xs tracking-wide text-slate-500 uppercase">
      <span class="h-px flex-1 bg-slate-200 dark:bg-slate-700"></span>
      or add it by hand
      <span class="h-px flex-1 bg-slate-200 dark:bg-slate-700"></span>
    </div>
    <ConnectStep />
  </Step>
  <Step n={3} title="What your agent can do"><ToolList /></Step>
</PageLayout>
