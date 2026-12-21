<script lang="ts">
  import { accountUrl, normalizeServer } from '@ntfy-mcp/shared';

  import { createToken } from '../lib/api';
  import { session } from '../lib/session.svelte';
  import { randomTopic, topicEndpoint } from '../lib/topic-endpoint';
  import PublicServers from './PublicServers.svelte';
  import ServerField from './ServerField.svelte';

  type Tab = 'paste' | 'password';

  let tab = $state<Tab>('paste');
  let username = $state('');
  let password = $state('');
  let error = $state('');
  let busy = $state(false);

  const endpoint = $derived(topicEndpoint(session.topic, session.defaultServer));

  async function signIn(event: SubmitEvent) {
    event.preventDefault();
    busy = true;
    error = '';
    try {
      session.token = await createToken({ server: normalizeServer(session.server), username, password });
      password = '';
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }
</script>

<div class="space-y-4">
  <div class="tabs" role="tablist">
    <button
      role="tab"
      aria-selected={session.mode === 'token'}
      class="tab"
      class:tab-active={session.mode === 'token'}
      onclick={() => (session.mode = 'token')}
    >
      With an account
    </button>
    <button
      role="tab"
      aria-selected={session.mode === 'topic'}
      class="tab"
      class:tab-active={session.mode === 'topic'}
      onclick={() => (session.mode = 'topic')}
    >
      One topic, no account
    </button>
  </div>

  {#if session.mode === 'token'}
    <p class="muted">
      The agent acts as your ntfy user: it can use your reserved and protected topics and sees which topics
      you subscribed to.
    </p>
    <ServerField />

    <div class="tabs" role="tablist">
      <button
        role="tab"
        aria-selected={tab === 'paste'}
        class="tab"
        class:tab-active={tab === 'paste'}
        onclick={() => (tab = 'paste')}
      >
        Paste a token
      </button>
      <button
        role="tab"
        aria-selected={tab === 'password'}
        class="tab"
        class:tab-active={tab === 'password'}
        onclick={() => (tab = 'password')}
      >
        Sign in with a password
      </button>
    </div>

    {#if tab === 'paste'}
      <ol class="muted list-decimal space-y-2 pl-5">
        <li>
          Open your <a class="link" href={accountUrl(session.server)} target="_blank" rel="noreferrer">
            ntfy account
          </a> and sign in.
        </li>
        <li>
          Under <strong>Access tokens</strong>, choose <strong>Create access token</strong>, and paste it
          below.
        </li>
      </ol>
      <label class="mt-3 block">
        <span class="eyebrow mb-1 block">Access token</span>
        <input
          class="input"
          type="password"
          autocomplete="off"
          spellcheck="false"
          placeholder="tk_…"
          bind:value={session.token}
        />
      </label>
    {:else}
      <form class="space-y-3" onsubmit={signIn}>
        <p class="muted">
          This server creates an access token labelled “ntfy MCP” on your ntfy server. Your password is sent
          to ntfy once and never stored; you can delete the token in your ntfy account at any time.
        </p>
        <label class="block">
          <span class="eyebrow mb-1 block">Username</span>
          <input class="input" autocomplete="username" spellcheck="false" required bind:value={username} />
        </label>
        <label class="block">
          <span class="eyebrow mb-1 block">Password</span>
          <input
            class="input"
            type="password"
            autocomplete="current-password"
            required
            bind:value={password}
          />
        </label>
        <button class="btn btn-primary" type="submit" disabled={busy || !session.server}>
          {busy ? 'Creating…' : 'Create access token'}
        </button>
      </form>
    {/if}

    {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}
    {#if session.token}<p class="alert alert-success">✓ Token ready, continue with the next step.</p>{/if}
  {:else}
    <p class="muted">
      No account needed: the agent gets its own address that only works with this topic. Subscribe to the same
      topic in the ntfy app. On ntfy.sh anyone who knows a topic's name can read and write it, so pick a name
      that is hard to guess.
    </p>
    <label class="block">
      <span class="eyebrow mb-1 block">Topic name or URL</span>
      <div class="flex items-center gap-2">
        <input
          class="input"
          spellcheck="false"
          placeholder="mytopic or https://ntfy.example.com/mytopic"
          bind:value={session.topic}
        />
        <button
          type="button"
          class="btn btn-secondary shrink-0"
          onclick={() => (session.topic = randomTopic())}
        >
          Random name
        </button>
      </div>
    </label>
    {#if endpoint?.error}<p class="alert alert-error" role="alert">{endpoint.error}</p>{/if}
    {#if endpoint?.path}<p class="alert alert-success">✓ Topic ready, continue with the next step.</p>{/if}
  {/if}
  <PublicServers />
</div>
