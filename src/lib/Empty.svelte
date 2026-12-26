<script lang="ts">
  import TitleBar from './TitleBar.svelte';
  let { onopen }: { onopen: () => void } = $props();
</script>

<TitleBar name="Jhalak" />
<main>
  <img src="/logo.svg" alt="" width="96" height="96" />
  <h1>Jhalak</h1>
  <p>Drop a video, photo or PDF here.</p>
  <button onclick={onopen}>Open a file</button>
  <small>Ctrl+O. F1 shows the shortcuts.</small>
</main>

<style>
  main { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding-bottom: 44px; }
  h1 { margin: 12px 0 0; font: 46px/1.3 Righteous, sans-serif; }
  p { margin: 0 0 12px; opacity: 0.8; }
  button { height: 44px; padding: 0 22px; border: 0; border-radius: 12px; background: var(--accent); color: var(--on-accent); font-weight: 600; }
  small { opacity: 0.55; }
</style>
