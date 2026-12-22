<script lang="ts">
  import type { Kind } from './file';
  import Icon from './Icon.svelte';
  import { everywhere, shortcuts } from './shortcuts';

  let { kind }: { kind?: Kind } = $props();
  let box: HTMLDialogElement;

  export function open() { if (!box.open) box.showModal(); }

  // "Ctrl++" is Ctrl and the plus key
  const parts = (keys: string) => keys.split(/\+(?=.)/);
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
<dialog bind:this={box} aria-labelledby="shortcuts-title" onclick={(e) => { if (e.target === box) box.close(); }}
  onkeydown={(e) => { e.stopPropagation(); if (e.key === 'F1') { e.preventDefault(); box.close(); } }}>
  <div class="inside">
    <header>
      <h2 id="shortcuts-title">Shortcuts</h2>
      <button class="icon-btn" aria-label="Close shortcuts" onclick={() => box.close()}><Icon name="close" size={18} /></button>
    </header>
    <ul class={{ long: kind }}>
      {#each [...(kind ? shortcuts[kind] : []), ...everywhere] as [keys, what] (what)}
        <li><span>{what}</span><span class="keys">{#each keys as k (k)}<span>{#each parts(k) as part, i (i)}<kbd>{part}</kbd>{/each}</span>{/each}</span></li>
      {/each}
    </ul>
  </div>
</dialog>

<style>
  dialog {
    width: min(760px, calc(100vw - 40px)); max-height: calc(100vh - 80px); padding: 0; border: 1px solid var(--line); border-radius: 20px; overflow: hidden;
    background: var(--panel); color: var(--text); box-shadow: 0 30px 70px rgba(0, 0, 0, 0.45);
  }
  dialog::backdrop { background: rgba(10, 5, 22, 0.6); }
  .inside { display: flex; flex-direction: column; max-height: calc(100vh - 82px); }
  header { display: flex; align-items: center; justify-content: space-between; padding: 16px 16px 8px 24px; }
  h2 { margin: 0; font: 24px/1.25 Gloock, serif; }
  ul { margin: 0; padding: 0 24px 20px; list-style: none; overflow-y: auto; }
  .long { columns: 2 280px; column-gap: 40px; }
  li { min-height: 40px; display: flex; align-items: center; justify-content: space-between; gap: 16px; border-bottom: 1px solid var(--line); font-size: 13px; break-inside: avoid; }
  .keys { display: flex; gap: 10px; flex: none; }
  .keys > span { display: flex; gap: 3px; }
  kbd { min-width: 24px; padding: 2px 7px; border-radius: 7px; background: var(--chip); font: 12px/1.5 'Readex Pro Variable', sans-serif; text-align: center; }
</style>
