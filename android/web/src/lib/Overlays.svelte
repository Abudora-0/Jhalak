<script lang="ts">
  import { answer, dialog, toast } from './dialog.svelte';

  let typed = $state('');
  let box = $state<HTMLDialogElement>();

  $effect(() => {
    if (dialog.ask && box && !box.open) {
      typed = '';
      box.showModal();
    }
  });

  const choose = (value: string) => answer(dialog.ask?.field ? typed : value);
</script>

{#if dialog.ask}
  <dialog bind:this={box} oncancel={(e) => { e.preventDefault(); answer(null); }}>
    <form onsubmit={(e) => { e.preventDefault(); choose(dialog.ask!.choices.at(-1)!.value); }}>
      <h2>{dialog.ask.title}</h2>
      {#if dialog.ask.body}<p>{dialog.ask.body}</p>{/if}
      {#if dialog.ask.field}
        <input type={dialog.ask.field.type} inputmode={dialog.ask.field.numbers ? 'numeric' : undefined} bind:value={typed} autocomplete="off" />
      {/if}
      <div>
        <button type="button" class="btn" onclick={() => answer(null)}>Cancel</button>
        {#each dialog.ask.choices as c (c.value)}
          <button type="button" class={['btn', c.look]} onclick={() => choose(c.value)}>{c.label}</button>
        {/each}
      </div>
    </form>
  </dialog>
{/if}

<div class="toast" role="status" aria-live="polite">
  {#if toast.text}<span class={{ bad: toast.bad }}>{toast.text}</span>{/if}
</div>

<style>
  dialog {
    width: min(420px, calc(100vw - 32px)); padding: 22px; border: 1px solid var(--line); border-radius: 20px;
    background: var(--panel); color: var(--text); box-shadow: 0 30px 70px rgba(0, 0, 0, 0.45);
  }
  dialog::backdrop { background: rgba(10, 5, 22, 0.6); }
  h2 { margin: 0 0 6px; font: 22px/1.25 Gloock, serif; }
  p { margin: 0 0 16px; opacity: 0.85; overflow-wrap: anywhere; }
  input { margin-bottom: 16px; }
  div { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
  .toast { position: fixed; inset: auto 0 72px; display: grid; justify-items: center; pointer-events: none; z-index: 20; }
  .toast span { max-width: 86vw; padding: 10px 18px; border-radius: 14px; background: #1b0f31; color: #fff; border: 1px solid rgba(255, 255, 255, 0.14); overflow-wrap: anywhere; }
  .toast .bad { background: #7d1f3c; }
</style>
