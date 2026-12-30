<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { onMount } from 'svelte';
  import Dialog from '../lib/Dialog.svelte';
  import { deleteFile, extOf, folderOf, nameOf, openFiles, pictureUrl, readableSize, showInFolder, siblings, type OpenFile } from '../lib/file';
  import { recent } from '../lib/recent';
  import Icon from '../lib/Icon.svelte';
  import TitleBar from '../lib/TitleBar.svelte';
  import { useTab } from '../lib/tabs.svelte';
  import Toast from '../lib/Toast.svelte';
  import { printSheets } from '../lib/print';
  import { pinch, zoomFactor } from '../lib/zoom';
  import EditView from './EditView.svelte';
  import Filmstrip from './Filmstrip.svelte';
  import { asShown } from './picture';

  const SLIDE = 4000; // ms

  interface Info { bytes: number; taken: string | null; sheets: number | null }

  let { file }: { file: OpenFile } = $props();
  const win = getCurrentWindow();
  const tab = useTab();

  // svelte-ignore state_referenced_locally
  let path = $state(file.path);
  let paths = $state<string[]>([]);
  let version = $state(0);
  let size = $state<{ w: number; h: number } | null>(null);
  let broken = $state(false);
  let problem = $state(''); // why it is broken
  let info = $state<Info | null>(null);
  let details = $state(localStorage.getItem('details') !== 'off');
  let thumbs = $state(localStorage.getItem('filmstrip') !== 'off');
  let clean = $state(false); // only the photo, inside the window
  let editing = $state(false);
  let turns = $state(0);
  let flipped = $state(false);
  let full = $state(false);
  let slideshow = $state<'on' | 'paused' | null>(null);
  let still = $state(false); // the mouse has not moved for a while
  let stillTimer = 0;
  let busy = false;
  let zoom = $state<number | null>(null); // CSS px per image px, null means fit
  let pan = $state({ x: 0, y: 0 });
  let stage = $state({ w: 0, h: 0 });
  let grab: { x: number; y: number } | null = $state(null);
  let dialog: Dialog;
  let toast: Toast;

  const index = $derived(paths.indexOf(path));
  const vector = $derived(extOf(path) === 'svg');
  const sideways = $derived(turns % 2 !== 0);
  const bare = $derived(full || clean); // the photo gets all the room there is
  const fit = $derived.by(() => {
    if (!size || !stage.w) return 1;
    const [w, h] = sideways ? [size.h, size.w] : [size.w, size.h];
    const room = bare ? Math.min(stage.w / w, stage.h / h) : Math.min((stage.w * 0.92) / w, Math.max(80, stage.h - 152) / h);
    return vector ? room : Math.min(room, 1 / devicePixelRatio);
  });
  const scale = $derived(zoom ?? fit);
  const percent = $derived(Math.round(scale * devicePixelRatio * 100));

  $effect(() => {
    const current = path;
    info = null;
    invoke<Info>('image_info', { path: current }).then((i) => { if (path === current) info = i; }, () => {});
  });
  $effect(() => localStorage.setItem('details', details ? 'on' : 'off'));
  $effect(() => localStorage.setItem('filmstrip', thumbs ? 'on' : 'off'));

  async function refresh() {
    const from = path;
    const folder = await siblings(from);
    // An unchanged list stays, or the filmstrip would jump back to the middle
    if (folder.paths.join('|') !== paths.join('|')) paths = folder.paths;
    // The same name may have been typed in another case
    if (path === from) path = paths[folder.index];
  }
  async function explain() {
    const failed = path;
    broken = true;
    problem = '';
    const why = await invoke<string>('image_problem', { path: failed });
    if (path === failed) problem = why;
  }
  onMount(() => {
    refresh();
    // The file may have changed since it was first opened
    const stops = [
      win.onResized(async () => { full = await win.isFullscreen(); if (!full) slideshow = null; }),
      // Files may have come or gone in the meantime
      win.onFocusChanged(({ payload: focused }) => { if (focused) refresh(); }),
    ];
    const unhook = tab.reopened(() => { broken = false; version++; refresh(); });
    return () => { unhook(); stops.forEach((s) => s.then((stop) => stop())); };
  });
  function toggleClean() {
    clean = !clean;
    moved(); // the controls fade out once the mouse rests
  }
  async function toggleFull() {
    full = !(await win.isFullscreen());
    await win.setFullscreen(full);
  }

  /** Opens the folder in the comic reader, at this picture. */
  function readAsComic() {
    const pages = paths.filter((p) => /\.(jpe?g|jfif|png|webp|gif|bmp|avif)$/i.test(p));
    recent<{ page: number; at: number }>('comic-page').set(folderOf(path), { page: Math.max(0, pages.indexOf(path)), at: 0 });
    openFiles([folderOf(path)]);
  }

  async function toggleSlideshow() {
    if (slideshow) return toggleFull();
    if (paths.length < 2) return toast.show('There is only one image in this folder');
    if (!full) await toggleFull();
    slideshow = 'on';
    toast.show('Space pauses, Esc ends the slideshow');
  }
  // Counts from when the photo is on screen, so a slow one gets its full time too
  $effect(() => {
    if (slideshow !== 'on' || !tab.active || (!size && !broken)) return;
    const timer = setTimeout(() => step(1), broken ? 1000 : SLIDE);
    return () => clearTimeout(timer);
  });
  function moved() {
    still = false;
    clearTimeout(stillTimer);
    stillTimer = window.setTimeout(() => (still = true), 2000);
  }

  const picture = (extraTurn = 0, background?: string) => asShown(`${pictureUrl(path)}?v=${version}`, { width: size!.w, height: size!.h, turns: turns + extraTurn, flipped }, vector, background);
  async function copy() {
    if (!size || busy) return;
    busy = true;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture() })]);
      toast.show('Picture copied');
    } catch (e) {
      toast.show(`The picture could not be copied. ${e instanceof Error ? e.message : e}`, true);
    } finally {
      busy = false;
    }
  }
  async function print() {
    if (!size || busy) return;
    busy = true;
    let url = '';
    try {
      const wide = sideways ? size.h > size.w : size.w > size.h;
      url = URL.createObjectURL(await picture(wide ? 1 : 0, '#fff'));
      await printSheets([url], 'some');
    } catch (e) {
      toast.show(`The picture could not be printed. ${e instanceof Error ? e.message : e}`, true);
    } finally {
      URL.revokeObjectURL(url);
      busy = false;
    }
  }

  function show(next: string) {
    if (next === path) return;
    path = next;
    tab.showing(next);
    size = null;
    broken = false;
    zoom = null;
    pan = { x: 0, y: 0 };
    turns = 0;
    flipped = false;
  }
  function step(by: number) {
    if (paths.length < 2) return;
    const wasBroken = broken;
    show(paths[(index + by + paths.length) % paths.length]);
    if (wasBroken) refresh(); // it may have been deleted elsewhere
  }

  function limitPan(x: number, y: number, s: number) {
    if (!size) return { x: 0, y: 0 };
    const [w, h] = sideways ? [size.h, size.w] : [size.w, size.h];
    const mx = Math.max(0, (w * s - stage.w) / 2 + 40);
    const my = Math.max(0, (h * s - stage.h) / 2 + 80);
    return {
      x: w * s <= stage.w ? 0 : Math.min(mx, Math.max(-mx, x)),
      y: h * s <= stage.h ? 0 : Math.min(my, Math.max(-my, y)),
    };
  }
  /** Zooms while keeping the point under the cursor in place. */
  function zoomTo(target: number, cx = 0, cy = 0) {
    const next = Math.min(32, Math.max(Math.min(fit, 0.02), target));
    const k = next / scale;
    pan = limitPan(cx - (cx - pan.x) * k, cy - (cy - pan.y) * k, next);
    zoom = Math.abs(next - fit) < 1e-4 ? null : next;
  }
  const toFit = () => { zoom = null; pan = { x: 0, y: 0 }; };

  function fromCentre(e: MouseEvent) {
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return [e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2] as const;
  }
  function onwheel(e: WheelEvent) {
    e.preventDefault();
    zoomTo(scale * zoomFactor(e), ...fromCentre(e));
  }
  function ondblclick(e: MouseEvent) {
    if (zoom === null) zoomTo(1 / devicePixelRatio, ...fromCentre(e));
    else toFit();
  }
  function onpinch(factor: number, x: number, y: number, b: DOMRect) {
    grab = null;
    zoomTo(scale * factor, x - b.left - b.width / 2, y - b.top - b.height / 2);
  }
  function onpointerdown(e: PointerEvent) {
    if (e.button !== 0 || !e.isPrimary) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    grab = { x: e.clientX - pan.x, y: e.clientY - pan.y };
  }
  function onpointermove(e: PointerEvent) {
    if (grab) pan = limitPan(e.clientX - grab.x, e.clientY - grab.y, scale);
  }

  // The picture is turned first and mirrored second, so a mirrored one turns the other way
  function rotate() { turns += flipped ? -1 : 1; pan = { x: 0, y: 0 }; }
  function flip() { flipped = !flipped; }

  async function remove() {
    const target = path;
    if (slideshow) slideshow = 'paused';
    const answer = await dialog.open({
      title: 'Delete this file?',
      body: `${nameOf(target)} will move to the Recycle Bin.`,
      choices: [{ label: 'Delete', value: 'delete', look: 'danger' }],
    });
    if (answer !== 'delete') return;
    let found = false;
    try {
      found = await deleteFile(target);
    } catch (e) {
      toast.show(String(e), true);
      return;
    }
    const next = paths[index + 1] ?? paths[index - 1];
    if (!next) return tab.close();
    show(next);
    await refresh();
    toast.show(found ? 'Moved to the Recycle Bin' : 'That image was already gone');
  }

  async function saved(out: string) {
    editing = false;
    toast.show(`Saved ${nameOf(out)}`);
    version++;
    await refresh();
  }

  function onkeydown(e: KeyboardEvent) {
    if (!tab.active || editing || e.altKey) return;
    if (e.ctrlKey) {
      const run = { c: copy, p: print }[e.key.toLowerCase()];
      if (run) { e.preventDefault(); run(); }
      return;
    }
    const keys: Record<string, () => void> = {
      ArrowLeft: () => step(-1), ArrowRight: () => step(1),
      '+': () => zoomTo(scale * 1.25), '=': () => zoomTo(scale * 1.25), '-': () => zoomTo(scale / 1.25),
      '0': toFit, '1': () => zoomTo(1 / devicePixelRatio),
      r: rotate, f: flip, i: () => (details = !details), Delete: remove,
      e: startEdit, c: readAsComic, h: toggleClean, t: () => (thumbs = !thumbs), F5: toggleSlideshow, F11: toggleFull,
      Escape: () => { if (full) toggleFull(); else clean = false; },
    };
    if (slideshow) keys[' '] = () => { slideshow = slideshow === 'on' ? 'paused' : 'on'; toast.show(slideshow === 'on' ? 'Slideshow goes on' : 'Slideshow paused'); };
    const run = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (run) { e.preventDefault(); run(); }
  }
  async function startEdit() {
    if (!canEdit) return;
    if (full) await toggleFull();
    clean = false;
    editing = true;
  }
  // An icon is a set of small pictures, so a crop of one makes little sense
  const canEdit = $derived(!vector && extOf(path) !== 'ico' && !broken && size !== null);
</script>

<svelte:window {onkeydown} onpointermove={moved} />

{#if editing && size}
  <EditView {path} width={size.w} height={size.h} turns={((turns % 4) + 4) % 4} {flipped} oncancel={() => (editing = false)} onsaved={saved} />
{:else}
  {#if !full}
    <div class={['head', { over: clean, gone: clean && still }]}><TitleBar name={nameOf(path)} detail={paths.length ? `${index + 1} of ${paths.length}` : ''} /></div>
  {/if}
  <div class="middle">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class={['stage', { grab: grab !== null, big: scale > fit, still: bare && still }]} {@attach pinch(onpinch)} bind:clientWidth={stage.w} bind:clientHeight={stage.h}
      {onwheel} {ondblclick} {onpointerdown} {onpointermove} onpointerup={() => (grab = null)} onpointercancel={() => (grab = null)}>
      {#if broken}
        <p class="broken">{problem}</p>
      {:else}
        <!-- An img element never runs scripts inside an SVG -->
        <img class="photo" src="{pictureUrl(path)}?v={version}" alt={nameOf(path)} draggable="false"
          onload={(e) => {
            const i = e.currentTarget as HTMLImageElement;
            size = { w: i.naturalWidth || 300, h: i.naturalHeight || 300 };
            if (size.h > size.w * 3) toast.show('A long strip. Press C to read it in the comic reader.');
          }}
          onerror={explain}
          style:width="{(size?.w ?? 0) * scale}px" style:height="{(size?.h ?? 0) * scale}px"
          style:visibility={size ? 'visible' : 'hidden'} style:border-radius={zoom === null && !bare ? '10px' : '0'}
          style:image-rendering={percent >= 300 && !vector ? 'pixelated' : 'auto'}
          style:transform="translate(-50%, -50%) translate({pan.x}px, {pan.y}px) scaleX({flipped ? -1 : 1}) rotate({turns * 90}deg)" />
      {/if}
    </div>
    {#if !full}<div class={['tools', 'glass', { low: clean, gone: clean && still }]}>
      <button class="edit" disabled={!canEdit} title={vector || extOf(path) === 'ico' ? `${extOf(path).toUpperCase()} files cannot be edited` : 'Edit (E)'} onclick={startEdit}><Icon name="crop" />Edit</button>
      <button class="icon-btn" aria-label="Rotate" title="Rotate (R)" onclick={rotate}><Icon name="rotate" /></button>
      <button class="icon-btn" aria-label="Flip" title="Flip (F)" onclick={flip}><Icon name="flip" /></button>
      <button class="icon-btn" aria-label="Zoom out" title="Zoom out (-)" onclick={() => zoomTo(scale / 1.25)}><Icon name="minus" /></button>
      <button class="percent" aria-label="Fit to window" title="Fit to window (0)" onclick={toFit}>{percent}%</button>
      <button class="icon-btn" aria-label="Zoom in" title="Zoom in (+)" onclick={() => zoomTo(scale * 1.25)}><Icon name="plus" /></button>
      <button class={['icon-btn', { on: details }]} aria-label="Photo details" aria-pressed={details} title="Details (I)" onclick={() => (details = !details)}><Icon name="info" /></button>
      <button class={['icon-btn', { on: thumbs }]} aria-label="Photo strip" aria-pressed={thumbs} title="Photo strip (T)" onclick={() => (thumbs = !thumbs)}><Icon name="film" /></button>
      <button class={['icon-btn', { on: clean }]} aria-label="Photo only" aria-pressed={clean} title="Photo only, in this window (H)" onclick={toggleClean}><Icon name="expand" /></button>
      <button class="icon-btn" aria-label="Copy" title="Copy (Ctrl+C)" disabled={!size} onclick={copy}><Icon name="copy" /></button>
      <button class="icon-btn" aria-label="Read as a comic" title="Read the folder as a comic (C)" onclick={readAsComic}><Icon name="book" /></button>
      <button class="icon-btn" aria-label="Slideshow" title="Slideshow (F5)" disabled={paths.length < 2} onclick={toggleSlideshow}><Icon name="slideshow" /></button>
      <button class="icon-btn" aria-label="Delete" title="Delete (Del)" onclick={remove}><Icon name="trash" /></button>
    </div>{/if}
    {#if details && !bare}
      <aside>
        <div class="about">
          <h2>Details</h2>
          <button class="icon-btn" aria-label="Hide details" title="Hide details (I)" onclick={() => (details = false)}><Icon name="close" size={16} /></button>
        </div>
        <dl>
          <div><dt>Size</dt><dd>{size ? `${size.w} x ${size.h}` : ''}</dd></div>
          <div><dt>File</dt><dd>{info ? `${readableSize(info.bytes)} ${extOf(path).toUpperCase()}` : ''}</dd></div>
          {#if info?.taken}<div><dt>Taken</dt><dd>{info.taken}</dd></div>{/if}
          {#if info?.sheets && info.sheets > 1}<div><dt>Sheets</dt><dd>First of {info.sheets}</dd></div>{/if}
          <div><dt>Folder</dt><dd><button class="folder" title="Show in Explorer (Ctrl+E)" onclick={() => showInFolder().catch((e) => toast.show(String(e), true))}>{nameOf(folderOf(path)) || folderOf(path)}</button></dd></div>
        </dl>
      </aside>
    {/if}
  </div>
  {#if thumbs && !bare}<Filmstrip {paths} current={path} {version} onpick={show} />{/if}
{/if}
<Dialog bind:this={dialog} />
<Toast bind:this={toast} />

<style>
  .head.over { position: absolute; inset: 0 0 auto; z-index: 5; }
  .head, .tools { transition: opacity 0.2s; }
  /* Faded controls come back under the mouse */
  .gone:not(:hover, :focus-within) { opacity: 0; }
  .middle { flex: 1; min-height: 0; display: flex; position: relative; container-type: inline-size; }
  .stage { flex: 1; min-width: 0; position: relative; overflow: hidden; touch-action: none; }
  .stage.big { cursor: grab; }
  .stage.grab { cursor: grabbing; }
  .photo { position: absolute; left: 50%; top: 50%; max-width: none; box-shadow: 0 30px 70px rgba(0, 0, 0, 0.55); }
  .broken { position: absolute; inset: 0; margin: auto; width: fit-content; max-width: min(520px, 80%); height: fit-content; text-align: center; opacity: 0.8; }
  .tools {
    position: absolute; top: 14px; left: calc((100% - var(--side, 0px)) / 2); transform: translateX(-50%);
    display: flex; gap: 4px; align-items: center; padding: 5px; border-radius: 18px; white-space: nowrap;
    width: max-content; max-width: calc(100% - 16px); flex-wrap: wrap; justify-content: center;
  }
  .tools.low { top: auto; bottom: 16px; }
  .middle:has(aside) { --side: 300px; }
  .edit {
    height: 44px; display: inline-flex; align-items: center; gap: 8px; padding: 0 18px; border: 0; border-radius: 12px;
    background: var(--accent); color: var(--on-accent); font-weight: 600;
  }
  .percent { min-width: 44px; height: 44px; padding: 0; border: 0; border-radius: 12px; background: transparent; font-size: 13px; font-variant-numeric: tabular-nums; }
  aside { width: 300px; flex: none; padding: 20px; background: var(--panel); font-size: 13px; overflow-y: auto; }
  .about { display: flex; align-items: center; justify-content: space-between; margin: -10px -10px 0 0; }
  h2 { margin: 0; font-size: 16px; font-weight: 600; }
  dl { margin: 0; }
  dl div { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--line); }
  dt { opacity: 0.75; }
  dd { margin: 0; text-align: right; overflow: hidden; text-overflow: ellipsis; }
  .folder { max-width: 100%; padding: 0; border: 0; background: none; text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; overflow: hidden; text-overflow: ellipsis; }
  .folder:hover { color: var(--accent); }
  .stage.still { cursor: none; }
  /* On a narrow window the panel floats over the photo instead of squeezing it */
  @container (max-width: 780px) {
    aside { position: absolute; right: 0; top: 72px; bottom: 0; width: 240px; }
    .tools { --side: 0px; }
  }
</style>
