<script lang="ts">
  let { class: className = '' }: { class?: string } = $props();
</script>

<!-- Same mark as public/favicon.svg: a bell with a prompt on it, and a notification dot. -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" class={className} aria-hidden="true">
  <defs>
    <linearGradient id="logo-gradient" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#34d399" />
      <stop offset="1" stop-color="#0f766e" />
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="14" fill="url(#logo-gradient)" />
  <path
    d="M32 13c-7.7 0-13 6-13 13.5v8.3L15 41.5c-.6 1 .1 2.5 1.3 2.5h31.4c1.2 0 1.9-1.5 1.3-2.5l-4-6.7v-8.3C45 19 39.7 13 32 13z"
    fill="#fff"
  />
  <path d="M26.5 47.5a5.5 5.5 0 0 0 11 0z" fill="#fff" fill-opacity=".85" />
  <circle cx="46" cy="18" r="7" fill="#fbbf24" stroke="#0f766e" stroke-width="2.5" />
  <path
    d="M26 30l6 4-6 4"
    fill="none"
    stroke="#0f766e"
    stroke-width="3"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
</svg>
