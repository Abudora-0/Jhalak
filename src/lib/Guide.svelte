<script lang="ts">
  import Icon from './Icon.svelte';

  let box: HTMLDialogElement;
  let done: HTMLButtonElement;

  export function open() {
    if (box.open) return;
    box.showModal();
    done.focus();
  }

  const topics = [
    ['Open a file', 'Drop it on the window, or press Ctrl+O. Files share the window as tabs, and videos get a window of their own.'],
    ['Make Jhalak your default', 'In Windows Settings open Apps, then Default apps, choose Jhalak and pick the file types.'],
    ['Video', 'Drag sideways to seek. Drag up or down on the left for brightness and on the right for volume. Hold to play at double speed.'],
    ['Photos', 'Scroll to zoom and use the arrow keys for the next one. Press E to crop, resize or adjust a copy.'],
    ['Comics and manga', 'Open a CBZ file or a folder of pages. Read long strips by scrolling, or turn pages one or two at a time, right to left or left to right.'],
    ['Word, Excel, Markdown and code', 'Open them for a quick read, search them with Ctrl+F, and use Open with when you want to edit.'],
    ['PDF', 'Edit a line of text, highlight, write, draw, sign, fill forms and reorder pages. Your original is kept unless you choose to overwrite it.'],
    ['Library', 'The window Jhalak starts with lists what you opened lately. The logo at the top left brings it back.'],
    ['Shortcuts and updates', 'F1 lists every shortcut. The gear at the top has updates and this guide.'],
  ];
</script>

<dialog bind:this={box} class="sheet guide" aria-labelledby="guide-title" onkeydown={(e) => e.stopPropagation()}>
  <div class="top">
    <h2 id="guide-title">Welcome to Jhalak</h2>
    <button class="icon-btn" aria-label="Close guide" onclick={() => box.close()}><Icon name="close" size={18} /></button>
  </div>
  <dl>
    {#each topics as [title, text] (title)}
      <div><dt>{title}</dt><dd>{text}</dd></div>
    {/each}
  </dl>
  <div class="end"><button bind:this={done} class="action main" onclick={() => box.close()}>Got it</button></div>
</dialog>

<style>
  :global(dialog.sheet.guide) { width: min(780px, calc(100vw - 40px)); }
  dl { margin: 0; padding: 0 24px; max-height: calc(100vh - 200px); overflow-y: auto; columns: 2 300px; column-gap: 32px; }
  dl div { padding: 10px 0; border-top: 1px solid var(--line); break-inside: avoid; }
  dt { font-weight: 600; }
  dd { margin: 2px 0 0; font-size: 13px; opacity: 0.8; }
  .end { display: flex; justify-content: flex-end; padding: 8px 24px 20px; }
</style>
