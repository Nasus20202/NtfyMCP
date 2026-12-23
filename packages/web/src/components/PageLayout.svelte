<script lang="ts">
  import Shared from '@mcp-commons/web/components/PageLayout.svelte';
  import type { Snippet } from 'svelte';

  import { REPO_URL } from '../lib/constants';
  import Logo from './Logo.svelte';

  let { children }: { children: Snippet } = $props();
</script>

<Shared
  title="ntfy MCP"
  tagline="Let your AI agent send push notifications to your phone and desktop with ntfy, and read what arrives. Works with ntfy.sh and self-hosted servers. Stateless: your token is never stored."
  repoUrl={REPO_URL}
  gradient="bg-gradient-to-br from-emerald-700 via-teal-700 to-cyan-900"
>
  {#snippet logo()}
    <Logo class="hidden size-32 shrink-0 drop-shadow-2xl sm:block lg:size-40" />
  {/snippet}
  {@render children()}
</Shared>
