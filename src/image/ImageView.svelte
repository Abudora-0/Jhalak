<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { onMount } from 'svelte';
  import Dialog from '../lib/Dialog.svelte';
  import { deleteFile, extOf, fileUrl, folderOf, nameOf, nowShowing, readableSize, siblings, type OpenFile } from '../lib/file';
  import Icon from '../lib/Icon.svelte';
  import TitleBar from '../lib/TitleBar.svelte';
  import Toast from '../lib/Toast.svelte';
  import EditView from './EditView.svelte';
  import Filmstrip from './Filmstrip.svelte';

  interface Info { bytes: number; taken: string | null }

  let { file }: { file: OpenFile } = $props();
  const win = getCurrentWindow();

  // svelte-ignore state_referenced_locally
  let path = $state(file.path);
  let paths = $state<string[]>([]);
  let version = $state(0);
  let size = $state<{ w: number; h: number } | null>(null);
  let broken = $state(false);
  let info = $state<Info | null>(null);
  let details = $state(localStorage.getItem('details') !== 'off');
  let editing = $state(false);
  let turns = $state(0);
  let flipped = $state(false);
  let full = $state(false);
  let zoom = $state<number | null>(null); // CSS px per image px, null means fit
  let pan = $state({ x: 0, y: 0 });
  let stage = $state({ w: 0, h: 0 });
  let grab: { x: number; y: number } | null = $state(null);
  let dialog: Dialog;
  let toast: Toast;

  const index = $derived(paths.indexOf(path));
  const vector = $derived(extOf(path) === 'svg');
  const sideways = $derived(turns % 2 !== 0);
  const fit = $derived.by(() => {
    if (!size || !stage.w) return 1;
    const [w, h] = sideways ? [size.h, size.w] : [size.w, size.h];
    const room = full ? Math.min(stage.w / w, stage.h / h) : Math.min((stage.w * 0.92) / w, Math.max(80, stage.h - 152) / h);
    return vector ? room : Math.min(room, 1 / devicePixelRatio);
  });
  const scale = $derived(zoom ?? fit);
  const percent = $derived(Math.round(scale * devicePixelRatio * 100));

  $effect(() => {
    const current = path;
    win.setTitle(nameOf(current));
    info = null;
    invoke<Info>('image_info', { path: current }).then((i) => { if (path === current) info = i; }, () => {});
  });
  $effect(() => localStorage.setItem('details', details ? 'on' : 'off'));

  async function refresh() {
    const folder = await siblings(path);
    paths = folder.paths;
    // The same name may have been typed in another case
    if (path.toLowerCase() === paths[folder.index].toLowerCase()) path = paths[folder.index];
  }
  onMount(() => {
    refresh();
    // The file may have changed since it was first opened
    const stops = [
      win.listen('reopened', () => { broken = false; version++; refresh(); }),
      win.onResized(async () => { full = await win.isFullscreen(); }),
    ];
    return () => stops.forEach((s) => s.then((stop) => stop()));
  });
  async function toggleFull() {
    full = !(await win.isFullscreen());
    await win.setFullscreen(full);
  }

  function show(next: string) {
    if (next === path) return;
    path = next;
    nowShowing(next);
    size = null;
    broken = false;
    zoom = null;
    pan = { x: 0, y: 0 };
    turns = 0;
    flipped = false;
  }
  function step(by: number) {
    if (paths.length > 1) show(paths[(index + by + paths.length) % paths.length]);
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
    zoomTo(scale * Math.exp(-e.deltaY * 0.0015), ...fromCentre(e));
  }
  function ondblclick(e: MouseEvent) {
    if (zoom === null) zoomTo(1 / devicePixelRatio, ...fromCentre(e));
    else toFit();
  }
  function onpointerdown(e: PointerEvent) {
    if (e.button !== 0) return;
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
    const answer = await dialog.open({
      title: 'Delete this file?',
      body: `${nameOf(target)} will move to the Recycle Bin.`,
      choices: [{ label: 'Delete', value: 'delete', look: 'danger' }],
    });
    if (answer !== 'delete') return;
    try {
      await deleteFile(target);
    } catch (e) {
      toast.show(String(e), true);
      return;
    }
    const next = paths[index + 1] ?? paths[index - 1];
    if (!next) return win.close();
    show(next);
    await refresh();
    toast.show('Moved to the Recycle Bin');
  }

  async function saved(out: string) {
    editing = false;
    toast.show(`Saved ${nameOf(out)}`);
    version++;
    await refresh();
  }

  function onkeydown(e: KeyboardEvent) {
    if (editing || e.ctrlKey || e.altKey) return;
    const keys: Record<string, () => void> = {
      ArrowLeft: () => step(-1), ArrowRight: () => step(1),
      '+': () => zoomTo(scale * 1.25), '=': () => zoomTo(scale * 1.25), '-': () => zoomTo(scale / 1.25),
      '0': toFit, '1': () => zoomTo(1 / devicePixelRatio),
      r: rotate, f: flip, i: () => (details = !details), Delete: remove,
      e: startEdit, F11: toggleFull, Escape: () => { if (full) toggleFull(); },
    };
    const run = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (run) { e.preventDefault(); run(); }
  }
  async function startEdit() {
    if (!canEdit) return;
    if (full) await toggleFull();
    editing = true;
  }
  const canEdit = $derived(!vector && !broken && size !== null);
</script>

<svelte:window {onkeydown} />

{#if editing && size}
  <EditView {path} width={size.w} height={size.h} turns={((turns % 4) + 4) % 4} {flipped} oncancel={() => (editing = false)} onsaved={saved} />
{:else}
  {#if !full}<TitleBar name={nameOf(path)} detail={paths.length ? `${index + 1} of ${paths.length}` : ''} />{/if}
  <div class="middle">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class={['stage', { grab: grab !== null, big: scale > fit }]} bind:clientWidth={stage.w} bind:clientHeight={stage.h}
      {onwheel} {ondblclick} {onpointerdown} {onpointermove} onpointerup={() => (grab = null)} onpointercancel={() => (grab = null)}>
      {#if broken}
        <p class="broken">This image could not be read. The file may be damaged.</p>
      {:else}
        <!-- An img element never runs scripts inside an SVG -->
        <img class="photo" src="{fileUrl(path)}?v={version}" alt={nameOf(path)} draggable="false"
          onload={(e) => { const i = e.currentTarget as HTMLImageElement; size = { w: i.naturalWidth || 300, h: i.naturalHeight || 300 }; }}
          onerror={() => (broken = true)}
          style:width="{(size?.w ?? 0) * scale}px" style:height="{(size?.h ?? 0) * scale}px"
          style:visibility={size ? 'visible' : 'hidden'} style:border-radius={zoom === null && !full ? '10px' : '0'}
          style:image-rendering={percent >= 300 && !vector ? 'pixelated' : 'auto'}
          style:transform="translate(-50%, -50%) translate({pan.x}px, {pan.y}px) scaleX({flipped ? -1 : 1}) rotate({turns * 90}deg)" />
      {/if}
    </div>
    {#if !full}<div class="tools glass">
      <button class="edit" disabled={!canEdit} title={vector ? 'SVG files cannot be edited' : 'Edit (E)'} onclick={startEdit}><Icon name="crop" />Edit</button>
      <button class="icon-btn" aria-label="Rotate" title="Rotate (R)" onclick={rotate}><Icon name="rotate" /></button>
      <button class="icon-btn" aria-label="Flip" title="Flip (F)" onclick={flip}><Icon name="flip" /></button>
      <button class="icon-btn" aria-label="Zoom out" title="Zoom out (-)" onclick={() => zoomTo(scale / 1.25)}><Icon name="minus" /></button>
      <button class="percent" aria-label="Fit to window" title="Fit to window (0)" onclick={toFit}>{percent}%</button>
      <button class="icon-btn" aria-label="Zoom in" title="Zoom in (+)" onclick={() => zoomTo(scale * 1.25)}><Icon name="plus" /></button>
      <button class={['icon-btn', { on: details }]} aria-label="Photo details" aria-pressed={details} title="Details (I)" onclick={() => (details = !details)}><Icon name="info" /></button>
      <button class="icon-btn" aria-label="Delete" title="Delete (Del)" onclick={remove}><Icon name="trash" /></button>
    </div>{/if}
    {#if details && !full}
      <aside>
        <h2>Details</h2>
        <dl>
          <div><dt>Size</dt><dd>{size ? `${size.w} x ${size.h}` : ''}</dd></div>
          <div><dt>File</dt><dd>{info ? `${readableSize(info.bytes)} ${extOf(path).toUpperCase()}` : ''}</dd></div>
          {#if info?.taken}<div><dt>Taken</dt><dd>{info.taken}</dd></div>{/if}
          <div><dt>Folder</dt><dd title={folderOf(path)}>{nameOf(folderOf(path)) || folderOf(path)}</dd></div>
        </dl>
      </aside>
    {/if}
  </div>
  {#if !full}<Filmstrip {paths} current={path} {version} onpick={show} />{/if}
{/if}
<Dialog bind:this={dialog} />
<Toast bind:this={toast} />

<style>
  .middle { flex: 1; min-height: 0; display: flex; position: relative; container-type: inline-size; }
  .stage { flex: 1; min-width: 0; position: relative; overflow: hidden; }
  .stage.big { cursor: grab; }
  .stage.grab { cursor: grabbing; }
  .photo { position: absolute; left: 50%; top: 50%; max-width: none; box-shadow: 0 30px 70px rgba(0, 0, 0, 0.55); }
  .broken { position: absolute; inset: 0; margin: auto; height: 1.5em; text-align: center; opacity: 0.8; }
  .tools {
    position: absolute; top: 14px; left: calc((100% - var(--side, 0px)) / 2); transform: translateX(-50%);
    display: flex; gap: 4px; align-items: center; padding: 5px; border-radius: 18px; white-space: nowrap;
  }
  .middle:has(aside) { --side: 300px; }
  .edit {
    height: 44px; display: inline-flex; align-items: center; gap: 8px; padding: 0 18px; border: 0; border-radius: 12px;
    background: var(--accent); color: var(--on-accent); font-weight: 600;
  }
  .percent { min-width: 44px; height: 44px; padding: 0; border: 0; border-radius: 12px; background: transparent; font-size: 13px; font-variant-numeric: tabular-nums; }
  aside { width: 300px; flex: none; padding: 20px; background: var(--panel); font-size: 13px; overflow-y: auto; }
  h2 { margin: 0 0 8px; font-size: 16px; font-weight: 600; }
  dl { margin: 0; }
  dl div { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--line); }
  dt { opacity: 0.75; }
  dd { margin: 0; text-align: right; overflow: hidden; text-overflow: ellipsis; }
  /* On a narrow window the panel floats over the photo instead of squeezing it */
  @container (max-width: 780px) {
    aside { position: absolute; right: 0; top: 72px; bottom: 0; width: 240px; }
    .tools { --side: 0px; }
  }
</style>
