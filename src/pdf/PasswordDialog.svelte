<script lang="ts">
  let box: HTMLDialogElement;
  let value = $state('');
  let wrong = $state(false);
  let done: (v: string | null) => void = () => {};

  export function ask(again: boolean): Promise<string | null> {
    wrong = again;
    value = '';
    if (!box.open) box.showModal();
    return new Promise((resolve) => (done = resolve));
  }
  function finish(answer: string | null) { box.close(); done(answer); }
</script>

<dialog bind:this={box} oncancel={(e) => { e.preventDefault(); finish(null); }}>
  <form onsubmit={(e) => { e.preventDefault(); if (value) finish(value); }}>
    <h2>This PDF is locked</h2>
    <label>Password<input type="password" autocomplete="off" bind:value aria-invalid={wrong} /></label>
    {#if wrong}<p>That password did not work. Try again.</p>{/if}
    <div><button type="button" onclick={() => finish(null)}>Cancel</button><button class="main" disabled={!value}>Open</button></div>
  </form>
</dialog>

<style>
  dialog { width: 380px; max-width: calc(100vw - 32px); padding: 24px; border: 1px solid var(--line); border-radius: 20px; background: #fff; color: var(--text); }
  dialog::backdrop { background: rgba(27, 15, 49, 0.45); }
  h2 { margin: 0 0 14px; font: 24px/1.25 Gloock, serif; }
  label { display: grid; gap: 6px; font-size: 13px; }
  input { height: 44px; padding: 0 14px; border: 1px solid var(--line-strong); border-radius: 12px; background: #f7f5fc; color: inherit; font: inherit; user-select: text; }
  p { margin: 8px 0 0; color: #b3204a; font-size: 13px; }
  div { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
  button { height: 44px; padding: 0 18px; border-radius: 12px; border: 1px solid var(--line-strong); background: transparent; font-weight: 500; }
  .main { border: 0; background: var(--accent); color: #fff; }
</style>
