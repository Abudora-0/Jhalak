<script lang="ts">
  import Icon from './Icon.svelte';

  let { onclose }: { onclose: () => void } = $props();

  const text = fetch('licences.txt').then((r) => r.text());
</script>

<dialog
  tabindex="-1"
  {@attach (element) => {
    const dialog = element as HTMLDialogElement;
    dialog.showModal();
    dialog.focus();
  }}
  oncancel={(e) => { e.preventDefault(); onclose(); }}
>
  <header>
    <button class="icon-btn" aria-label="Back" onclick={onclose}><Icon name="back" /></button>
    <h1>Licences</h1>
  </header>
  {#await text then notices}
    <pre>{notices}</pre>
  {/await}
</dialog>

<style>
  dialog { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: var(--bg); color: var(--text); }
  dialog[open] { display: flex; flex-direction: column; }
  dialog:focus { outline: none; }
  header { flex: none; display: flex; align-items: center; gap: 4px; min-height: 60px; padding: 0 6px; background: var(--titlebar); }
  h1 { margin: 0 0 0 6px; font-size: 17px; font-weight: 500; }
  pre { flex: 1; min-height: 0; margin: 0; padding: 12px 16px 32px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 11.5px; line-height: 1.5; color: var(--muted); user-select: text; }
</style>
