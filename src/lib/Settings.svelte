<script lang="ts">
  import { getVersion } from '@tauri-apps/api/app';
  import { Channel, invoke } from '@tauri-apps/api/core';
  import Icon from './Icon.svelte';
  import { remembering, setRemembering } from './library';

  let { onguide, onshortcuts }: { onguide: () => void; onshortcuts: () => void } = $props();
  let box: HTMLDialogElement;
  let version = $state('');
  let latest = $state('');
  let status = $state('');
  let busy = $state(false);
  let keep = $state(remembering());

  export function open() {
    getVersion().then((v) => (version = v));
    keep = remembering();
    if (!box.open) box.showModal();
  }

  function leave(next: () => void) {
    box.close();
    next();
  }

  async function check() {
    busy = true;
    status = 'Checking…';
    try {
      latest = (await invoke<string | null>('check_update')) ?? '';
      status = latest ? `Version ${latest} is ready.` : 'You have the latest version.';
    } catch (why) {
      status = String(why);
    }
    busy = false;
  }

  async function update() {
    busy = true;
    status = 'Downloading…';
    const progress = new Channel<number>();
    progress.onmessage = (percent) => { if (busy) status = `Downloading… ${percent}%`; };
    try {
      await invoke('install_update', { progress });
      busy = false;
      status = 'Downloaded. Jhalak updates once its windows are closed.';
      latest = '';
    } catch (why) {
      busy = false;
      status = String(why);
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
<dialog bind:this={box} class="sheet settings" aria-labelledby="settings-title" onclick={(e) => { if (e.target === box) box.close(); }} onkeydown={(e) => e.stopPropagation()}>
  <div class="top">
    <h2 id="settings-title">Settings</h2>
    <button class="icon-btn" aria-label="Close settings" onclick={() => box.close()}><Icon name="close" size={18} /></button>
  </div>
  <ul>
    <li>
      <div>
        <h3>Version {version}</h3>
        <p role="status">{status || 'Jhalak goes online only when you check.'}</p>
      </div>
      {#if latest}
        <button class="action main" disabled={busy} onclick={update}>Update now</button>
      {:else}
        <button class="action" disabled={busy} onclick={check}>Check for updates</button>
      {/if}
    </li>
    <li>
      <div><h3>Library</h3><p>Keep a list of the files you open. Turning this off empties it.</p></div>
      <div class="pair">
        <button class={['action', { main: keep }]} aria-pressed={keep} onclick={() => { keep = true; setRemembering(true); }}>On</button>
        <button class={['action', { main: !keep }]} aria-pressed={!keep} onclick={() => { keep = false; setRemembering(false); }}>Off</button>
      </div>
    </li>
    <li>
      <div><h3>Guide</h3><p>How to open files and what you can do with them.</p></div>
      <button class="action" onclick={() => leave(onguide)}>Show guide</button>
    </li>
    <li>
      <div><h3>Keyboard shortcuts</h3><p>Also on F1.</p></div>
      <button class="action" onclick={() => leave(onshortcuts)}>Show shortcuts</button>
    </li>
  </ul>
</dialog>

<style>
  ul { margin: 0; padding: 0 24px 12px; list-style: none; }
  li { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 0; border-top: 1px solid var(--line); }
  h3 { margin: 0; font-size: 14px; font-weight: 600; }
  p { margin: 2px 0 0; font-size: 12px; opacity: 0.75; }
  li > .action { flex: none; min-width: 150px; }
  .pair { flex: none; display: flex; gap: 6px; }
  .pair .action { width: 72px; }
</style>
