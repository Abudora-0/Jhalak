<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { getCurrentWebview } from '@tauri-apps/api/webview';
  import { isPaper } from './doc/types';
  import { currentFile, nameOf, nowShowing, openFiles, openLibrary, pickFiles, pickFolder, showInFolder, type OpenFile } from './lib/file';
  import Empty from './lib/Empty.svelte';
  import Guide from './lib/Guide.svelte';
  import { opened } from './lib/library';
  import Settings from './lib/Settings.svelte';
  import type Shortcuts from './lib/Shortcuts.svelte';
  import Toast from './lib/Toast.svelte';
  import Tooltip from './lib/Tooltip.svelte';

  let file = $state<OpenFile | null | undefined>();
  let dropping = $state(false);
  let toast: Toast;
  let settings: Settings;
  let guide: Guide;

  async function open(paths: string[]) {
    if (!paths.length) return;
    const refused = await openFiles(paths);
    if (refused.length) toast.show(`Jhalak cannot open ${refused.map(nameOf).join(', ')}`, true);
  }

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
    currentFile().then((f) => {
      document.documentElement.classList.toggle('video', f?.kind === 'video');
      document.documentElement.classList.toggle('light', f?.kind === 'pdf' || (f?.kind === 'document' && isPaper(f.path)));
      file = f;
      if (f) opened(f.path, f.kind);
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
      removeEventListener('wheel', keepScale);
      unlisten.then((stop) => stop());
    };
  });

  function switchPdf(path: string) {
    file = { path, name: nameOf(path), kind: 'pdf' };
    nowShowing(path);
    opened(path, 'pdf');
  }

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
      openLibrary();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      open(await (e.shiftKey ? pickFolder() : pickFiles()));
    } else if (e.key === 'F5' || e.key === 'F7' || (e.ctrlKey && 'rju'.includes(e.key.toLowerCase()))) {
      // Browser keys: a reload would drop unsaved work
      e.preventDefault();
    }
  }
</script>

<svelte:window {onkeydown} {onclick} oncontextmenu={(e) => e.preventDefault()} />

<!-- Each view is its own chunk, so a file never loads another type's engine -->
{#if file === null}
  <Empty onopen={open} />
{:else if file?.kind === 'video'}
  {#await import('./video/Video.svelte') then { default: View }}<View {file} />{/await}
{:else if file?.kind === 'image'}
  {#await import('./image/ImageView.svelte') then { default: View }}<View {file} />{/await}
{:else if file?.kind === 'comic'}
  {#await import('./comic/Reader.svelte') then { default: View }}<View {file} />{/await}
{:else if file?.kind === 'document'}
  {#await import('./doc/DocumentView.svelte') then { default: View }}<View {file} />{/await}
{:else if file?.kind === 'pdf'}
  {#await import('./pdf/PdfView.svelte') then { default: View }}
    {#key file}<View {file} onswitch={switchPdf} />{/key}
  {/await}
{/if}

{#if dropping}<div class="drop"><span>Drop to open</span></div>{/if}
{#if Help}<Help bind:this={help} kind={file?.kind} />{/if}
<Settings bind:this={settings} onguide={() => guide.open()} onshortcuts={showHelp} />
<Guide bind:this={guide} />
<Toast bind:this={toast} />
<Tooltip />

<style>
  .drop {
    position: fixed; inset: 8px; z-index: 30; display: grid; place-items: center; pointer-events: none;
    border: 2px dashed var(--accent); border-radius: 20px; background: color-mix(in srgb, var(--bg) 75%, transparent);
  }
  .drop span { font: 30px Gloock, serif; }
</style>
