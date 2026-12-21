<script lang="ts">
  import { session } from '../lib/session.svelte';
</script>

<label class="mb-4 block">
  <span class="eyebrow mb-1 block">ntfy server</span>
  <input
    class="input"
    type="url"
    spellcheck="false"
    placeholder="https://ntfy.example.com"
    bind:value={session.server}
  />
</label>
