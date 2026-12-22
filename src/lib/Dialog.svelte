<script lang="ts" module>
  export interface Choice { label: string; value: string; look?: 'main' | 'danger' }
  export interface Ask { title: string; body: string; choices: Choice[] }
</script>

<script lang="ts">
  let ask = $state<Ask | null>(null);
  let box: HTMLDialogElement;
  let done: (value: string | null) => void = () => {};

  /** Resolves with the chosen value, or null when dismissed. */
  export function open(question: Ask): Promise<string | null> {
    done(null);
    ask = question;
    box.showModal();
    return new Promise((resolve) => (done = resolve));
  }
  function finish(value: string | null) {
    const resolve = done;
    done = () => {};
    box.close();
    resolve(value);
  }
</script>

<dialog bind:this={box} oncancel={(e) => { e.preventDefault(); finish(null); }} onkeydown={(e) => e.stopPropagation()}>
  {#if ask}
    <h2>{ask.title}</h2>
    <p>{ask.body}</p>
    <div>
      <button onclick={() => finish(null)}>Cancel</button>
      {#each ask.choices as c (c.value)}
        <button class={c.look} onclick={() => finish(c.value)}>{c.label}</button>
      {/each}
    </div>
  {/if}
</dialog>

<style>
  dialog {
    width: min(420px, calc(100vw - 40px)); padding: 24px; border: 1px solid var(--line); border-radius: 20px;
    background: var(--panel); color: var(--text); box-shadow: 0 30px 70px rgba(0, 0, 0, 0.45);
  }
  dialog::backdrop { background: rgba(10, 5, 22, 0.6); }
  h2 { margin: 0 0 6px; font: 24px/1.25 Gloock, serif; }
  p { margin: 0 0 20px; opacity: 0.85; overflow-wrap: anywhere; }
  div { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
  button { height: 44px; padding: 0 18px; border-radius: 12px; border: 1px solid var(--line-strong); background: transparent; font-weight: 500; }
  button:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
  .main { border-color: transparent; background: var(--accent); color: var(--on-accent); }
  .danger { border-color: transparent; background: #d8345f; color: #fff; }
  .main:hover, .danger:hover { filter: brightness(1.08); background: var(--accent); }
  .danger:hover { background: #d8345f; }
</style>
