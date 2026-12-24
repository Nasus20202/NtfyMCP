<script lang="ts">
  import { accountUrl, type AuthorizeContextResponse } from '@ntfy-mcp/shared';
  import { onMount } from 'svelte';

  import PageLayout from '../components/PageLayout.svelte';
  import { fetchAuthorizeContext, submitConsent } from '../lib/api';
  import { requestFields } from '../lib/consent';
  import { onLinkClick } from '../lib/router.svelte';

  const query = window.location.search;

  let context = $state<AuthorizeContextResponse>();
  let loadError = $state('');
  let server = $state('');
  let token = $state('');
  let error = $state('');
  let busy = $state(false);

  onMount(() => {
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex';
    document.head.append(robots);

    fetchAuthorizeContext<AuthorizeContextResponse>(query).then(
      (loaded) => {
        context = loaded;
        server = loaded.defaultServer;
      },
      (e: unknown) => {
        loadError = e instanceof Error ? e.message : 'Invalid authorization request.';
      },
    );
    return () => robots.remove();
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    busy = true;
    error = '';
    try {
      window.location.assign(await submitConsent({ ...requestFields(query), server, token }));
    } catch (e) {
      error = e instanceof Error ? e.message : 'Something went wrong.';
      busy = false;
    }
  }
</script>

<PageLayout>
  <section class="card mx-auto max-w-2xl">
    {#if loadError}
      <h2 class="text-xl font-semibold tracking-tight">Cannot connect</h2>
      <p class="alert alert-error" role="alert">{loadError}</p>
      <a class="link mt-4 inline-block" href="/" onclick={onLinkClick}>Back to setup</a>
    {:else if !context}
      <div class="skeleton" aria-busy="true"></div>
    {:else}
      <h2 class="text-xl font-semibold tracking-tight">Connect your ntfy account</h2>
      <p class="muted mt-1">
        <code>{context.redirectHost}</code> wants to send and read notifications through this server, as you.
      </p>

      <h3 class="eyebrow mt-5">How do I get a token?</h3>
      <ol class="muted mt-2 list-decimal space-y-2 pl-5">
        <li>
          <a class="link" href={accountUrl(server)} target="_blank" rel="noopener">Open your ntfy account</a> and
          sign in.
        </li>
        <li>
          Under <strong>Access tokens</strong>, choose <strong>Create access token</strong>, and paste it
          below.
        </li>
      </ol>
      <p class="muted mt-3 text-sm">
        No account? Leave the token empty: your assistant can then use public topics only.
      </p>

      {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}

      <form class="mt-5 space-y-4" onsubmit={submit}>
        <label class="block space-y-1">
          <span class="eyebrow">ntfy server</span>
          <input class="input" type="url" required spellcheck="false" bind:value={server} />
        </label>
        <label class="block space-y-1">
          <span class="eyebrow">Access token (optional)</span>
          <input
            class="input"
            type="password"
            autocomplete="off"
            spellcheck="false"
            placeholder="tk_…"
            bind:value={token}
          />
        </label>
        <button class="btn btn-primary w-full py-2" type="submit" disabled={busy}>Allow access</button>
      </form>
      <p class="alert alert-note">
        🔒 The token is checked against your ntfy server, then sealed into an encrypted access token for your
        assistant. This server stores nothing.
      </p>
    {/if}
  </section>
</PageLayout>
