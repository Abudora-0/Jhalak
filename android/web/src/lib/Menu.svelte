<script lang="ts">
  import type { Snippet } from 'svelte';
  let { onclose, children }: { onclose: () => void; children: Snippet } = $props();
</script>

<!-- A tap outside the list lands on the dialog itself and closes it -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  tabindex="-1"
  {@attach (element) => {
    const dialog = element as HTMLDialogElement;
    dialog.showModal();
    dialog.focus(); // otherwise the first choice gets a focus ring
  }}
  oncancel={(e) => { e.preventDefault(); onclose(); }}
  onclick={(e) => e.target === e.currentTarget && onclose()}
>
  <div>{@render children()}</div>
</dialog>

<style>
  dialog {
    position: fixed; inset: 54px 8px auto auto; margin: 0; min-width: 220px; padding: 0; border: 1px solid var(--glass-line); border-radius: 16px;
    background: var(--panel); color: var(--text); box-shadow: 0 18px 50px rgba(0, 0, 0, 0.5);
  }
  dialog:focus { outline: none; }
  dialog::backdrop { background: rgba(10, 5, 22, 0.35); }
  div { padding: 8px; }
  div :global(p) { margin: 8px 10px 4px; font-size: 12px; color: var(--muted); }
  div :global(button) { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 44px; padding: 4px 10px; border: 0; border-radius: 10px; background: transparent; text-align: left; }
  div :global(button:active) { background: color-mix(in srgb, var(--text) 10%, transparent); }
  div :global(button[aria-checked='true']) { color: var(--accent); }
  div :global(button[aria-checked='true'])::after { content: ''; width: 8px; height: 8px; flex: none; border-radius: 50%; background: var(--accent); }
  div :global(small) { display: block; font-size: 12px; color: var(--muted); }
</style>
