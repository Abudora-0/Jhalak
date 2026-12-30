<script lang="ts">
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { onMount } from 'svelte';
  import { openLibrary } from './file';
  import Icon from './Icon.svelte';
  import { close, closeOthers, hasVideo, moveOut, show, tabs } from './tabs.svelte';

  let { name, detail = '', look = 'dark' }: { name: string; detail?: string; look?: 'dark' | 'light' | 'clear' } = $props();
  const win = getCurrentWindow();
  let maximized = $state(false);
  let menu = $state<{ id: number; x: number } | null>(null);

  const many = $derived(tabs.list.length > 1);
  const isShown = (id: number) => id === tabs.current && !tabs.home;
  // A window with a video keeps to that one file, so its library is another window
  const home = () => (tabs.list.length && !hasVideo() ? dispatchEvent(new CustomEvent('home')) : openLibrary());

  onMount(() => {
    const check = async () => { maximized = await win.isMaximized(); };
    check();
    const unlisten = win.onResized(check);
    return () => { unlisten.then((stop) => stop()); };
  });

  function openMenu(e: MouseEvent, id: number) {
    e.preventDefault();
    menu = { id, x: e.clientX };
  }
  function pick(run: (id: number) => void) {
    const id = menu!.id;
    menu = null;
    run(id);
  }
</script>

<svelte:window onpointerdown={(e) => { if (!(e.target as Element).closest('[role="menu"]')) menu = null; }} onblur={() => (menu = null)} />

<header class={look} data-tauri-drag-region>
  <button class="home" aria-label="Library" title="Library (Ctrl+L)" onclick={home}><img src="/logo.svg" alt="" width="26" height="26" /></button>
  {#if many}
    <div class="tabs" role="tablist" data-tauri-drag-region>
      {#each tabs.list as tab (tab.id)}
        <div class={['tab', { on: isShown(tab.id) }]}>
          <button class="title" role="tab" aria-selected={isShown(tab.id)} title={tab.file.path} onclick={() => show(tab.id)}
            oncontextmenu={(e) => openMenu(e, tab.id)} onauxclick={(e) => { if (e.button === 1) close(tab.id); }}>{tab.file.name}</button>
          <button class="shut" aria-label="Close {tab.file.name}" title="Close tab (Ctrl+W)" onclick={() => close(tab.id)}><Icon name="close" size={12} /></button>
        </div>
      {/each}
    </div>
  {:else}
    <span class="name" data-tauri-drag-region>{name}</span>
  {/if}
  {#if tabs.list.length && !hasVideo()}
    <button class="add" aria-label="Open another file" title="Open another file in a tab" onclick={home}><Icon name="plus" size={16} /></button>
  {/if}
  {#if !tabs.home}<span class="detail" data-tauri-drag-region>{detail}</span>{/if}
  <div class="controls">
    <button aria-label="Settings" onclick={() => dispatchEvent(new CustomEvent('settings'))}><Icon name="gear" size={16} /></button>
    <button aria-label="Minimise" onclick={() => win.minimize()}><Icon name="minimise" size={16} /></button>
    <button aria-label={maximized ? 'Restore' : 'Maximise'} onclick={() => win.toggleMaximize()}><Icon name={maximized ? 'restore' : 'maximise'} size={16} /></button>
    <button class="close" aria-label="Close" onclick={() => win.close()}><Icon name="close" size={16} /></button>
  </div>
  {#if menu}
    <div class="menu" role="menu" style:left="{menu.x}px">
      <button role="menuitem" onclick={() => pick(moveOut)}>Move to a new window</button>
      <button role="menuitem" onclick={() => pick(closeOthers)}>Close the other tabs</button>
      <button role="menuitem" onclick={() => pick(close)}>Close</button>
    </div>
  {/if}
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
  .home { flex: none; padding: 2px; border: 0; border-radius: 8px; background: transparent; }
  .home:hover, .add:hover { background: color-mix(in srgb, currentColor 14%, transparent); }
  .name { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tabs { align-self: stretch; display: flex; align-items: flex-end; gap: 2px; min-width: 0; }
  .tab { flex: 0 1 auto; width: 190px; min-width: 0; height: 36px; display: flex; align-items: center; border-radius: 10px 10px 0 0; }
  .tab:hover { background: color-mix(in srgb, currentColor 8%, transparent); }
  .tab.on { background: color-mix(in srgb, currentColor 14%, transparent); font-weight: 500; }
  .title { flex: 1; min-width: 0; height: 100%; padding: 0 0 0 12px; border: 0; background: transparent; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
  .shut { flex: none; width: 22px; height: 22px; margin: 0 6px; padding: 0; display: grid; place-items: center; border: 0; border-radius: 6px; background: transparent; opacity: 0.6; }
  .shut:hover { background: color-mix(in srgb, currentColor 18%, transparent); opacity: 1; }
  .add { flex: none; width: 30px; height: 30px; display: grid; place-items: center; border: 0; border-radius: 8px; background: transparent; }
  .detail { opacity: 0.75; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .controls { margin-left: auto; flex: none; display: flex; height: 100%; gap: 12px; }
  .controls button { width: 46px; border: 0; background: transparent; display: grid; place-items: center; }
  .controls button:hover { background: color-mix(in srgb, currentColor 12%, transparent); }
  .controls .close:hover { background: #d8345f; color: #fff; }
  .menu {
    position: absolute; top: 40px; z-index: 40; min-width: 210px; padding: 6px; display: flex; flex-direction: column;
    border-radius: 12px; border: 1px solid var(--line); background: var(--panel); color: var(--text); box-shadow: 0 12px 34px rgba(0, 0, 0, 0.35);
  }
  .menu button { height: 34px; padding: 0 10px; border: 0; border-radius: 8px; background: transparent; text-align: left; }
  .menu button:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
</style>
