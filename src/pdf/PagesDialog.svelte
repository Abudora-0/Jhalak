<script lang="ts">
  import { tick } from 'svelte';
  import { parsePages } from './ranges';

  let box: HTMLDialogElement;
  let input: HTMLInputElement;
  let value = $state('');
  let count = $state(1);
  let done: (pages: number[] | null) => void = () => {};
  const pages = $derived(parsePages(value, count));

  /** Resolves with page positions, or null when dismissed. */
  export async function ask(total: number, start: number): Promise<number[] | null> {
    count = total;
    value = String(start + 1);
    if (!box.open) box.showModal();
    await tick();
    input.select();
    return new Promise((resolve) => (done = resolve));
  }
  function finish(answer: number[] | null) { box.close(); done(answer); }
</script>

<dialog bind:this={box} oncancel={(e) => { e.preventDefault(); finish(null); }} onkeydown={(e) => e.stopPropagation()}>
  <form onsubmit={(e) => { e.preventDefault(); if (pages) finish([...pages]); }}>
    <h2>Save pages as a new PDF</h2>
    <label>Pages, for example 2-4, 7<input bind:this={input} autocomplete="off" spellcheck="false" bind:value aria-invalid={!pages} /></label>
    <p>{!pages ? `Type page numbers from 1 to ${count}.` : pages.length === 1 ? 'One page. This file stays as it is.' : `${pages.length} pages. This file stays as it is.`}</p>
    <div><button type="button" onclick={() => finish(null)}>Cancel</button><button class="main" disabled={!pages}>Save as...</button></div>
  </form>
</dialog>

<style>
  dialog { width: 400px; max-width: calc(100vw - 32px); padding: 24px; border: 1px solid var(--line); border-radius: 20px; background: #fff; color: var(--text); }
  dialog::backdrop { background: rgba(27, 15, 49, 0.45); }
  h2 { margin: 0 0 14px; font: 24px/1.25 Gloock, serif; }
  label { display: grid; gap: 6px; font-size: 13px; }
  input { height: 44px; padding: 0 14px; border: 1px solid var(--line-strong); border-radius: 12px; background: #f7f5fc; color: inherit; font: inherit; user-select: text; }
  p { margin: 8px 0 0; font-size: 13px; opacity: 0.8; }
  div { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
  button { height: 44px; padding: 0 18px; border-radius: 12px; border: 1px solid var(--line-strong); background: transparent; font-weight: 500; }
  button:hover:not(:disabled) { background: #efedf6; }
  .main, .main:hover:not(:disabled) { border-color: transparent; background: var(--accent); color: #fff; }
</style>
