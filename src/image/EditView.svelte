<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { save } from '@tauri-apps/plugin-dialog';
  import { onMount } from 'svelte';
  import Dialog from '../lib/Dialog.svelte';
  import { extOf, folderOf, nameOf, pictureUrl, stemOf } from '../lib/file';
  import Icon from '../lib/Icon.svelte';
  import NumberField from '../lib/NumberField.svelte';
  import Slider from '../lib/Slider.svelte';
  import TitleBar from '../lib/TitleBar.svelte';
  import Toast from '../lib/Toast.svelte';
  import { filterValues, isNeutral, matrix, neutral } from './adjust';
  import { centred, move, resize, toPixels, type Corner, type Rect } from './crop';

  let { path, width, height, turns: startTurns, flipped: startFlipped, oncancel, onsaved }: {
    path: string; width: number; height: number; turns: number; flipped: boolean;
    oncancel: () => void; onsaved: (out: string) => void;
  } = $props();

  const ratios: [string, number | null][] = [['Free', null], ['1:1', 1], ['4:3', 4 / 3], ['16:9', 16 / 9], ['3:2', 3 / 2], ['9:16', 9 / 16]];
  const corners: Corner[] = ['nw', 'ne', 'sw', 'se'];

  /* svelte-ignore state_referenced_locally */
  let turns = $state(startTurns);
  /* svelte-ignore state_referenced_locally */
  let flipped = $state(startFlipped);
  let ratio = $state(0);
  let adjust = $state({ ...neutral });
  let stage = $state({ w: 0, h: 0 });
  let target = $state<{ w: number; h: number } | null>(null); // null keeps the crop size
  let locked = $state(true);
  let saving = $state(false);
  let dialog: Dialog;
  let toast: Toast;
  let past = $state.raw<State[]>([]);
  let future = $state.raw<State[]>([]);

  // All crop numbers are in image pixels after turning and mirroring
  const w = $derived(turns % 2 ? height : width);
  const h = $derived(turns % 2 ? width : height);
  /* svelte-ignore state_referenced_locally */
  let crop = $state<Rect>({ x: 0, y: 0, w, h });
  const px = $derived(toPixels(crop, w, h));
  const out = $derived(target ?? { w: px.w, h: px.h });
  const scale = $derived(Math.min((stage.w - 100) / w, (stage.h - 80) / h, 1) || 0.1);
  const filter = $derived(isNeutral(adjust) ? '' : 'url(#adjust)');
  // Turns made in the viewer come along, but they are not edits yet
  const dirty = $derived(turns !== startTurns || flipped !== startFlipped || target !== null || !isNeutral(adjust) || px.w !== w || px.h !== h);

  const picture = $derived(
    `width:${width * scale}px;height:${height * scale}px;transform:translate(-50%,-50%) scaleX(${flipped ? -1 : 1}) rotate(${turns * 90}deg)`,
  );

  interface State { turns: number; flipped: boolean; ratio: number; crop: Rect; adjust: typeof neutral; target: { w: number; h: number } | null }
  const now = (): State => $state.snapshot({ turns, flipped, ratio, crop, adjust, target });
  const same = (a: State, b: State) => JSON.stringify(a) === JSON.stringify(b);
  const first = now();
  let kept = first; // the state that the next step of undo goes back to
  function keep() {
    const state = now();
    if (same(state, kept)) return;
    past = [...past.slice(-99), kept];
    future = [];
    kept = state;
  }
  // A drag changes something many times, but it is one step
  $effect(() => {
    now();
    const timer = setTimeout(keep, 300);
    return () => clearTimeout(timer);
  });
  function show(state: State) {
    kept = state;
    ({ turns, flipped, ratio } = state);
    crop = { ...state.crop };
    adjust = { ...state.adjust };
    target = state.target && { ...state.target };
  }
  function undo() {
    keep();
    const last = past.at(-1);
    if (!last) return;
    future = [kept, ...future];
    past = past.slice(0, -1);
    show(last);
  }
  function redo() {
    keep();
    const [next, ...rest] = future;
    if (!next) return;
    past = [...past, kept];
    future = rest;
    show(next);
  }
  function reset() {
    keep();
    const edited = kept;
    show(first);
    kept = edited;
    keep(); // so that undo brings the edits back
  }

  function pick(i: number) {
    ratio = i;
    crop = centred(w, h, ratios[i][1]);
    target = null;
  }
  function turn() {
    turns = (turns + (flipped ? 3 : 1)) % 4;
    crop = centred(w, h, ratios[ratio][1]);
    target = null;
  }
  function flip() {
    flipped = !flipped;
    crop = { ...crop, x: w - crop.x - crop.w };
  }

  function drag(e: PointerEvent, corner: Corner | null) {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const from = { x: e.clientX, y: e.clientY };
    const start = { ...crop };
    const anchor = corner && { x: corner.endsWith('w') ? start.x : start.x + start.w, y: corner.startsWith('n') ? start.y : start.y + start.h };
    const onmove = (m: PointerEvent) => {
      const dx = (m.clientX - from.x) / scale;
      const dy = (m.clientY - from.y) / scale;
      crop = corner && anchor
        ? resize(start, corner, anchor.x + dx, anchor.y + dy, w, h, ratios[ratio][1])
        : move(start, dx, dy, w, h);
      if (corner) target = null;
    };
    const end = () => {
      el.removeEventListener('pointermove', onmove);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
    };
    el.addEventListener('pointermove', onmove);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  function nudge(e: KeyboardEvent) {
    const by = e.shiftKey ? 10 : 1;
    const d = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
    if (d) { e.preventDefault(); crop = move(crop, d[0], d[1], w, h); }
  }

  function setWidth(v: number) { target = { w: v, h: locked ? Math.max(1, Math.round((v * px.h) / px.w)) : out.h }; }
  function setHeight(v: number) { target = { w: locked ? Math.max(1, Math.round((v * px.w) / px.h)) : out.w, h: v }; }

  async function saveCopy() {
    if (saving) return;
    const own = extOf(path);
    // Types that Jhalak reads but does not write
    const ext = { gif: 'png', tif: 'png', tiff: 'png', avif: 'jpg', heic: 'jpg', heif: 'jpg' }[own] ?? own;
    const chosen = await save({
      title: 'Save a copy',
      defaultPath: `${folderOf(path)}\\${stemOf(path)} edited.${ext}`,
      filters: [
        { name: 'Same type', extensions: [ext] },
        { name: 'JPEG', extensions: ['jpg'] }, { name: 'PNG', extensions: ['png'] },
        { name: 'WebP', extensions: ['webp'] }, { name: 'Bitmap', extensions: ['bmp'] },
      ],
    });
    if (chosen) await write(chosen);
  }
  async function write(dest: string) {
    saving = true;
    try {
      await invoke('save_image_copy', {
        path, dest,
        edit: { turns, flipped, crop: px, size: out, matrix: isNeutral(adjust) ? null : matrix(adjust) },
      });
      onsaved(dest);
    } catch (e) {
      toast.show(String(e), true);
    } finally {
      saving = false;
    }
  }

  async function mayDiscard() {
    if (!dirty) return true;
    return (await dialog.open({
      title: 'Discard your edits?',
      body: `The changes to ${nameOf(path)} have not been saved. The original file is untouched either way.`,
      choices: [{ label: 'Discard', value: 'discard', look: 'danger' }],
    })) === 'discard';
  }
  async function cancel() { if (await mayDiscard()) oncancel(); }

  onMount(() => {
    const win = getCurrentWindow();
    const unlisten = win.onCloseRequested(async (e) => {
      if (!(await mayDiscard())) e.preventDefault();
    });
    return () => { unlisten.then((stop) => stop()); };
  });

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') cancel();
    else if (!e.ctrlKey) return;
    const run = { s: saveCopy, z: e.shiftKey ? redo : undo, y: redo }[e.key.toLowerCase()];
    if (run) { e.preventDefault(); run(); }
  }
</script>

<svelte:window {onkeydown} />
<TitleBar name={nameOf(path)} detail="Editing" />
<svg width="0" height="0" class="defs" aria-hidden="true">
  <filter id="adjust" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1">
    <feColorMatrix type="matrix" values={filterValues(matrix(adjust))} />
  </filter>
</svg>

<div class="middle">
  <div class="stage" bind:clientWidth={stage.w} bind:clientHeight={stage.h}>
    <div class="canvas" style:width="{w * scale}px" style:height="{h * scale}px">
      <img class="photo dim" src={pictureUrl(path)} alt="" draggable="false" style={picture} style:filter />
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div class="crop" role="group" aria-label="Crop area, arrow keys move it" tabindex="0" onkeydown={nudge} onpointerdown={(e) => drag(e, null)}
        style:left="{crop.x * scale}px" style:top="{crop.y * scale}px" style:width="{crop.w * scale}px" style:height="{crop.h * scale}px">
        <div class="window">
          <div class="shift" style:left="{-crop.x * scale}px" style:top="{-crop.y * scale}px" style:width="{w * scale}px" style:height="{h * scale}px">
            <img class="photo" src={pictureUrl(path)} alt="Edited preview" draggable="false" style={picture} style:filter />
          </div>
        </div>
        <i style="left:33.3%;top:0;width:1px;height:100%"></i><i style="left:66.6%;top:0;width:1px;height:100%"></i>
        <i style="top:33.3%;left:0;height:1px;width:100%"></i><i style="top:66.6%;left:0;height:1px;width:100%"></i>
        <div class="frame"></div>
        {#each corners as c (c)}<div class="handle {c}" role="presentation" onpointerdown={(e) => drag(e, c)}></div>{/each}
      </div>
    </div>
  </div>

  <aside>
    <h2>Crop</h2>
    <div class="ratios">
      {#each ratios as [label], i (label)}
        <button class={{ on: i === ratio }} aria-pressed={i === ratio} onclick={() => pick(i)}>{label}</button>
      {/each}
    </div>
    <div class="turns">
      <button class="icon-btn" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!past.length && !dirty} onclick={undo}><Icon name="undo" /></button>
      <button class="icon-btn" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!future.length} onclick={redo}><Icon name="redo" /></button>
      <button class="icon-btn" aria-label="Rotate" title="Rotate" onclick={turn}><Icon name="rotate" /></button>
      <button class="icon-btn" aria-label="Flip" title="Flip" onclick={flip}><Icon name="flip" /></button>
    </div>
    <h2>Adjust</h2>
    <Slider label="Brightness" bind:value={adjust.brightness} />
    <Slider label="Contrast" bind:value={adjust.contrast} />
    <Slider label="Saturation" bind:value={adjust.saturation} />
    <Slider label="Warmth" bind:value={adjust.warmth} />
    <h2>Resize</h2>
    <div class="size">
      <NumberField label="Width" value={out.w} onchange={setWidth} />
      <button class={['icon-btn', { on: locked }]} aria-label="Keep proportions" aria-pressed={locked} title="Keep proportions" onclick={() => (locked = !locked)}><Icon name="link" size={18} /></button>
      <NumberField label="Height" value={out.h} onchange={setHeight} />
    </div>
    <div class="end">
      <button class="save" disabled={saving} onclick={saveCopy}>{saving ? 'Saving...' : 'Save a copy'}</button>
      <div class="pair">
        <button class="cancel" disabled={!dirty} onclick={reset}>Reset</button>
        <button class="cancel" onclick={cancel}>Cancel</button>
      </div>
    </div>
  </aside>
</div>
<Dialog bind:this={dialog} />
<Toast bind:this={toast} />

<style>
  .defs { position: absolute; }
  .middle { flex: 1; min-height: 0; display: flex; }
  .stage { flex: 1; min-width: 0; display: grid; place-items: center; overflow: hidden; }
  .canvas { position: relative; }
  .photo { position: absolute; left: 50%; top: 50%; max-width: none; pointer-events: none; }
  .dim { opacity: 0.35; }
  .crop { position: absolute; cursor: move; touch-action: none; }
  .window { position: absolute; inset: 0; overflow: hidden; background: var(--bg); }
  .shift { position: absolute; }
  .crop i { position: absolute; background: rgba(255, 255, 255, 0.55); pointer-events: none; }
  .frame { position: absolute; inset: 0; border: 2px solid #fff; pointer-events: none; }
  .handle { position: absolute; width: 20px; height: 20px; border-radius: 6px; background: var(--accent); touch-action: none; }
  /* Wider than it looks, so corners are easy to grab */
  .handle::after { content: ''; position: absolute; inset: -12px; }
  .nw { left: -9px; top: -9px; cursor: nwse-resize; }
  .ne { right: -9px; top: -9px; cursor: nesw-resize; }
  .sw { left: -9px; bottom: -9px; cursor: nesw-resize; }
  .se { right: -9px; bottom: -9px; cursor: nwse-resize; }
  aside { width: 300px; flex: none; padding: 20px; display: flex; flex-direction: column; gap: 12px; background: var(--panel); overflow-y: auto; }
  h2 { margin: 0; font-size: 14px; font-weight: 600; }
  .ratios { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .ratios button { height: 44px; border: 0; border-radius: 12px; background: var(--chip); }
  .ratios button:hover:not(.on) { filter: brightness(1.25); }
  .ratios .on { background: var(--accent); color: var(--on-accent); }
  .turns { display: flex; justify-content: space-around; border-radius: 12px; background: var(--chip); flex: none; }
  .size { display: flex; gap: 4px; align-items: center; font-size: 13px; }
  /* Stays in view when the window is too low for the whole panel */
  .end { position: sticky; bottom: -20px; display: flex; flex-direction: column; gap: 12px; margin: auto -20px -20px; padding: 12px 20px 20px; background: var(--panel); }
  .save { height: 48px; flex: none; border: 0; border-radius: 14px; background: var(--accent); color: var(--on-accent); font-weight: 600; }
  .cancel { height: 44px; flex: none; border-radius: 14px; border: 1px solid var(--line-strong); background: transparent; }
  .save:hover:not(:disabled) { filter: brightness(1.08); }
  .cancel:hover:not(:disabled) { background: var(--chip); }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
</style>
