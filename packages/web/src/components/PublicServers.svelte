<script lang="ts">
  import { PUBLIC_SERVERS } from '@ntfy-mcp/shared';

  import { session } from '../lib/session.svelte';
  import { useServer } from '../lib/topic-endpoint';
</script>

<details class="mt-4">
  <summary class="link cursor-pointer text-sm">ntfy.sh refuses messages? Use another public server</summary>
  <div class="mt-3 space-y-3 text-sm">
    <p class="muted">
      ntfy.sh limits free accounts and anonymous use per IP address. This server runs on Cloudflare and shares
      its addresses with others, so the daily quota on ntfy.sh can be used up before you send anything. A paid
      ntfy.sh plan is limited per account instead. Otherwise, use your own ntfy server or one of these
      community servers from ntfy's list. Their operators can read your messages. In the ntfy app, add the
      server under
      <em>Settings → Default server</em> or when subscribing.
    </p>
    <ul class="tool-list">
      {#each PUBLIC_SERVERS as server (server.host)}
        <li class="flex items-center gap-3 py-2">
          <code class="shrink-0">{server.host}</code>
          <span class="muted min-w-0 flex-1 truncate">{server.country} · {server.note}</span>
          <button
            type="button"
            class="btn btn-secondary shrink-0"
            onclick={() => useServer(session, server.host)}
          >
            Use
          </button>
        </li>
      {/each}
    </ul>
  </div>
</details>
