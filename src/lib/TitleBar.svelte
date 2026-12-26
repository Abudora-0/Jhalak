<script lang="ts">
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { onMount } from 'svelte';
  import { openLibrary } from './file';
  import Icon from './Icon.svelte';

  let { name, detail = '', look = 'dark' }: { name: string; detail?: string; look?: 'dark' | 'light' | 'clear' } = $props();
  const win = getCurrentWindow();
  let maximized = $state(false);

  onMount(() => {
    const check = async () => { maximized = await win.isMaximized(); };
    check();
    const unlisten = win.onResized(check);
    return () => { unlisten.then((stop) => stop()); };
  });
</script>

<header class={look} data-tauri-drag-region>
  <button class="home" aria-label="Library" title="Library (Ctrl+L)" onclick={openLibrary}><img src="/logo.svg" alt="" width="26" height="26" /></button>
  <span class="name" data-tauri-drag-region>{name}</span>
  <span class="detail" data-tauri-drag-region>{detail}</span>
  <div class="controls">
    <button aria-label="Settings" onclick={() => dispatchEvent(new CustomEvent('settings'))}><Icon name="gear" size={16} /></button>
    <button aria-label="Minimise" onclick={() => win.minimize()}><Icon name="minimise" size={16} /></button>
    <button aria-label={maximized ? 'Restore' : 'Maximise'} onclick={() => win.toggleMaximize()}><Icon name={maximized ? 'restore' : 'maximise'} size={16} /></button>
    <button class="close" aria-label="Close" onclick={() => win.close()}><Icon name="close" size={16} /></button>
  </div>
</header>

<style>
  header {
    position: relative;
    height: 44px;
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
    padding-left: 12px;
    font-size: 13px;
    background: var(--titlebar);
  }
  .clear { color: #fff; background: linear-gradient(rgba(10, 5, 22, 0.8), rgba(10, 5, 22, 0.45)); }
  .light { background: #fff; }
  img { display: block; pointer-events: none; }
  .home { padding: 2px; border: 0; border-radius: 8px; background: transparent; }
  .home:hover { background: color-mix(in srgb, currentColor 14%, transparent); }
  .name { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .detail { opacity: 0.75; white-space: nowrap; }
  .controls { margin-left: auto; display: flex; height: 100%; gap: 12px; }
  .controls button { width: 46px; border: 0; background: transparent; display: grid; place-items: center; }
  .controls button:hover { background: color-mix(in srgb, currentColor 12%, transparent); }
  .controls .close:hover { background: #d8345f; color: #fff; }
</style>
