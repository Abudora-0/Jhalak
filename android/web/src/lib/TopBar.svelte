<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  let { name, detail = '', onback, children }: { name: string; detail?: string; onback: () => void; children?: Snippet } = $props();
</script>

<header>
  <button class="icon-btn" aria-label="Back" onclick={onback}><Icon name="back" /></button>
  <div class="title">
    <span class="name" dir="auto">{name}</span>
    {#if detail}<span class="detail">{detail}</span>{/if}
  </div>
  {@render children?.()}
</header>

<style>
  header { flex: none; display: flex; align-items: center; gap: 2px; min-height: 56px; padding: 0 4px; background: var(--titlebar); border-bottom: 1px solid var(--line); }
  .title { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; margin-inline: 4px; }
  .name { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
  .detail { font-size: 12px; color: var(--muted); white-space: nowrap; }
</style>
