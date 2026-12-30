<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { getCurrentWebview } from '@tauri-apps/api/webview';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { isPaper } from './doc/types';
  import { nameOf, openFiles, openLibrary, pickFiles, pickFolder, showInFolder } from './lib/file';
  import Empty from './lib/Empty.svelte';
  import Guide from './lib/Guide.svelte';
  import Settings from './lib/Settings.svelte';
  import type Shortcuts from './lib/Shortcuts.svelte';
  import { close, currentTab, hasVideo, mayCloseAll, step, sync, tabs } from './lib/tabs.svelte';
  import TabView from './lib/TabView.svelte';
  import Toast from './lib/Toast.svelte';
  import Tooltip from './lib/Tooltip.svelte';

  const win = getCurrentWindow();
  const file = $derived(currentTab()?.file);
  let ready = $state(false);
  let dropping = $state(false);
  let toast: Toast;
  let settings: Settings;
  let guide: Guide;

  async function open(paths: string[]) {
    if (!paths.length) return;
    const refused = await openFiles(paths);
    if (refused.length) toast.show(`Jhalak cannot open ${refused.map(nameOf).join(', ')}`, true);
  }

  /** The library goes over the tabs. A window with a video has none, so there it gets its own. */
  function home() {
    if (!tabs.list.length) return;
    if (hasVideo()) openLibrary();
    else tabs.home = !tabs.home;
  }

  // The window looks and is named like the file in front
  $effect(() => {
    if (!ready) return;
    const shown = tabs.home ? undefined : file;
    document.documentElement.classList.toggle('video', shown?.kind === 'video');
    document.documentElement.classList.toggle('light', shown?.kind === 'pdf' || (shown?.kind === 'document' && isPaper(shown.path)));
    win.setTitle(shown?.name ?? 'Jhalak');
  });

  onMount(() => {
    // Once, the first time Jhalak runs
    if (!localStorage.getItem('guide')) {
      localStorage.setItem('guide', 'seen');
      guide.open();
    }
    const openSettings = () => settings.open(); // the gear in the title bar
    // A pinch or Ctrl+wheel zooms what a view shows, never the page around it
    const keepScale = (e: WheelEvent) => { if (e.ctrlKey) e.preventDefault(); };
    addEventListener('wheel', keepScale, { passive: false });
    addEventListener('settings', openSettings);
    addEventListener('home', home);
    const closing = win.onCloseRequested(async (e) => { if (!(await mayCloseAll())) e.preventDefault(); });
    // Listening starts first, so a file that arrives meanwhile is not missed
    const shows = win.listen<string>('show', ({ payload }) => sync(payload));
    shows.then(() => sync()).then(() => {
      ready = true;
      // Set when the app was started with a file it cannot show
      const refused = decodeURIComponent(location.hash.slice(1));
      if (refused) {
        history.replaceState(null, '', '/');
        toast.show(`Jhalak cannot open ${refused}`, true);
      }
    });
    const unlisten = getCurrentWebview().onDragDropEvent(({ payload }) => {
      dropping = payload.type === 'enter' || payload.type === 'over';
      if (payload.type !== 'drop') return;
      const isSubtitle = (f: string) => /\.(srt|ass|ssa|vtt|sub)$/i.test(f);
      if (file?.kind === 'video') {
        payload.paths.filter(isSubtitle).forEach((detail) => dispatchEvent(new CustomEvent('subtitle', { detail })));
        open(payload.paths.filter((f) => !isSubtitle(f)));
      } else open(payload.paths);
    });
    return () => {
      removeEventListener('settings', openSettings);
      removeEventListener('home', home);
      closing.then((stop) => stop());
      shows.then((stop) => stop());
      removeEventListener('wheel', keepScale);
      unlisten.then((stop) => stop());
    };
  });

  // A button that keeps the focus after a mouse click would swallow the next Space
  function onclick(e: MouseEvent) {
    const button = (e.target as Element).closest('button');
    if (e.detail && button && !button.closest('dialog, [role="menu"]')) button.blur();
  }

  let Help = $state<typeof Shortcuts>();
  let help = $state<Shortcuts>();
  async function showHelp() {
    Help ??= (await import('./lib/Shortcuts.svelte')).default;
    await tick();
    help?.open();
  }

  async function onkeydown(e: KeyboardEvent) {
    const typing = (e.target as HTMLElement).matches?.('input, textarea, select');
    if (e.ctrlKey && '+-=0'.includes(e.key)) e.preventDefault(); // page zoom
    if (e.key === 'F1' || (e.key === '?' && !typing)) {
      e.preventDefault();
      showHelp();
      return;
    }
    if (e.ctrlKey && e.key === ',') {
      e.preventDefault();
      settings.open();
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'e' && file) {
      e.preventDefault();
      showInFolder().catch((why) => toast.show(String(why), true));
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      if (tabs.list.length) home();
      else openLibrary();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      open(await (e.shiftKey ? pickFolder() : pickFiles()));
    } else if (e.ctrlKey && e.key === 'Tab') {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    } else if (e.ctrlKey && e.key.toLowerCase() === 'w') {
      e.preventDefault();
      if (tabs.home) tabs.home = false;
      else if (currentTab()) close(tabs.current);
      else win.close();
    } else if (e.key === 'Escape' && tabs.home) {
      tabs.home = false;
    } else if (e.key === 'F5' || e.key === 'F7' || (e.ctrlKey && 'rju'.includes(e.key.toLowerCase()))) {
      // Browser keys: a reload would drop unsaved work
      e.preventDefault();
    }
  }
</script>

<svelte:window {onkeydown} {onclick} oncontextmenu={(e) => e.preventDefault()} />

{#if ready}
  <div class="views">
    {#each tabs.list as tab (tab.id)}<TabView {tab} />{/each}
    {#if tabs.home || !tabs.list.length}<div class="home"><Empty onopen={open} /></div>{/if}
  </div>
{/if}

{#if dropping}<div class="drop"><span>Drop to open</span></div>{/if}
{#if Help}<Help bind:this={help} kind={file?.kind} />{/if}
<Settings bind:this={settings} onguide={() => guide.open()} onshortcuts={showHelp} />
<Guide bind:this={guide} />
<Toast bind:this={toast} />
<Tooltip />

<style>
  .views { position: relative; flex: 1; min-height: 0; }
  .home { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--bg); }
  .drop {
    position: fixed; inset: 8px; z-index: 30; display: grid; place-items: center; pointer-events: none;
    border: 2px dashed var(--accent); border-radius: 20px; background: color-mix(in srgb, var(--bg) 75%, transparent);
  }
  .drop span { font: 30px Gloock, serif; }
</style>
