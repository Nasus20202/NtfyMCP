<script lang="ts">
  import { NTFY_SH, PUBLIC_SERVERS } from '@ntfy-mcp/shared';

  import { session } from '../lib/session.svelte';
  import { formatCount, useServer } from '../lib/topic-endpoint';

  const DOCS_LIST = 'https://docs.ntfy.sh/integrations/#alternative-ntfy-servers';
  const PRICING = 'https://ntfy.sh/#pricing';
</script>

<div class="space-y-4">
  <p class="muted">
    ntfy.sh, the default, allows {formatCount(NTFY_SH.dailyMessages)} messages a day for free, counted
    <strong>per IP address</strong>, both without an account and with a free one. This server runs on
    Cloudflare, whose addresses it shares with many others, so that quota is often used up before you send
    anything. Your agent then gets an error saying “daily message quota reached”, even though you sent
    nothing.
  </p>
  <p class="alert alert-warning">
    If you see that error, pick one of these: a <a
      class="link"
      href={PRICING}
      target="_blank"
      rel="noreferrer"
    >
      paid ntfy.sh plan
    </a>, which is limited per account instead; your own ntfy server; or a community server below.
  </p>

  <div class="overflow-x-auto">
    <table class="w-full text-left text-sm">
      <thead class="eyebrow">
        <tr>
          <th class="py-2 pr-4 font-semibold">Server</th>
          <th class="py-2 pr-4 font-semibold">Hosted in</th>
          <th class="py-2 pr-4 font-semibold">Messages a day</th>
          <th class="py-2 pr-4 font-semibold">Kept for</th>
          <th class="py-2 pr-4 font-semibold">Accounts</th>
          <th class="py-2"><span class="sr-only">Use</span></th>
        </tr>
      </thead>
      <tbody class="divide-y divide-slate-200 dark:divide-slate-800">
        {#each [NTFY_SH, ...PUBLIC_SERVERS] as server (server.host)}
          <tr>
            <td class="py-2 pr-4"><code>{server.host}</code></td>
            <td class="muted py-2 pr-4">{server.country}</td>
            <td class="muted py-2 pr-4">
              {formatCount(server.dailyMessages)}{server === NTFY_SH ? ' per IP, shared' : ''}
            </td>
            <td class="muted py-2 pr-4">{server.cacheHours} h</td>
            <td class="muted py-2 pr-4">{server.accounts ? 'yes' : 'no'}</td>
            <td class="py-2 text-right">
              <button
                type="button"
                class="btn btn-secondary"
                aria-label={`Use ${server.host}`}
                onclick={() => useServer(session, server.host)}
              >
                Use
              </button>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <p class="muted text-sm">
    Community servers are from <a class="link" href={DOCS_LIST} target="_blank" rel="noreferrer">
      ntfy's list
    </a>
    and were checked to accept this server; others there were down or refused it. Their operators can read your
    messages, and nobody guarantees they stay up. An ntfy.sh account and token work on ntfy.sh only. In the ntfy
    app, add the server under <em>Settings → Default server</em> or when subscribing to the topic.
  </p>
</div>
