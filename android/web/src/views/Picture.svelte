<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { docUrl, siblings, type Doc } from '../lib/native';
  import Icon from '../lib/Icon.svelte';
  import { viewer } from '../lib/open';
  import { pinch } from '../lib/pinch';
  import { sortOrder } from '../lib/prefs';
  import TopBar from '../lib/TopBar.svelte';

  let { doc, onback }: { doc: Doc; onback: () => void } = $props();

  const MOST = 8;

  let docs = $state.raw<Doc[]>(untrack(() => [doc]));
  let index = $state(0);
  let scale = $state(1);
  let x = $state(0);
  let y = $state(0);
  let turn = $state(0);
  let slide = $state(0); // how far a swipe has pulled the picture
  let bare = $state(false);
  let moving = $state(false);
  let broken = $state(false);
  let natural = $state({ w: 0, h: 0 });
  let width = $state(0);
  let height = $state(0);

  const shown = $derived(docs[index]);
  // A long strip would be a sliver if fitted to the screen: it is shown at full width and scrolled
  const tall = $derived(natural.w > 0 && natural.h / natural.w > 2.5);
  let zoom = $state(1);
  const side = $derived(turn % 180 !== 0);
  const detail = $derived(
    [docs.length > 1 ? `${index + 1} of ${docs.length}` : '', natural.w && !/\.svg$/i.test(shown.name) ? `${natural.w} × ${natural.h}` : ''].filter(Boolean).join(' · '),
  );

  onMount(() => {
    let closed = false;
    // The picture itself is on the screen already: the rest of its folder follows
    siblings(doc.id, sortOrder()).then((folder) => {
      if (closed || !folder.docs.length) return;
      docs = folder.docs.map((d, i) => (i === folder.index ? doc : d));
      index = folder.index;
    }).catch(() => {});
    viewer.removed = gone;
    return () => {
      closed = true;
      viewer.removed = undefined;
    };
  });

  /** A deleted picture makes way for the next one. */
  function gone(path: string) {
    const left = docs.filter((d) => d.path !== path);
    if (!left.length || left.length === docs.length) return false;
    reset();
    broken = false;
    natural = { w: 0, h: 0 };
    index = Math.min(index, left.length - 1);
    docs = left;
    return true;
  }

  function reset() {
    scale = 1;
    x = y = slide = 0;
    turn = 0;
    zoom = 1;
  }
  function step(by: number) {
    if (!docs[index + by]) return;
    reset();
    broken = false;
    natural = { w: 0, h: 0 };
    index += by;
  }

  // The picture cannot be dragged past its own edges
  function hold() {
    const fitted = natural.w ? Math.min((side ? height : width) / natural.w, (side ? width : height) / natural.h) : 1;
    const w = (side ? natural.h : natural.w) * fitted * scale;
    const h = (side ? natural.w : natural.h) * fitted * scale;
    const mostX = Math.max(0, (w - width) / 2);
    const mostY = Math.max(0, (h - height) / 2);
    x = Math.min(mostX, Math.max(-mostX, x));
    y = Math.min(mostY, Math.max(-mostY, y));
  }

  /** Zoom to `to`, keeping the point at (px, py) from the middle where it is. */
  function zoomAt(to: number, px: number, py: number) {
    const next = Math.min(MOST, Math.max(1, to));
    x = px - ((px - x) * next) / scale;
    y = py - ((py - y) * next) / scale;
    scale = next;
    hold();
  }

  const points = new Map<number, { x: number; y: number }>();
  let start = { x: 0, y: 0, time: 0 };
  let travelled = 0;
  let lastTap = { time: 0, x: 0, y: 0 };
  let tapTimer = 0;
  let pinched = false;

  function middle(e: PointerEvent) {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 };
  }

  function down(e: PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    points.set(e.pointerId, middle(e));
    moving = true;
    if (points.size === 1) {
      start = { ...middle(e), time: e.timeStamp };
      travelled = 0;
      pinched = false;
    } else pinched = true;
  }

  function move(e: PointerEvent) {
    const before = points.get(e.pointerId);
    if (!before) return;
    const now = middle(e);
    const dx = now.x - before.x;
    const dy = now.y - before.y;
    travelled += Math.abs(dx) + Math.abs(dy);
    if (points.size === 2) {
      const other = [...points].find(([id]) => id !== e.pointerId)![1];
      const apart = Math.hypot(before.x - other.x, before.y - other.y);
      const factor = apart ? Math.hypot(now.x - other.x, now.y - other.y) / apart : 1;
      x += dx / 2;
      y += dy / 2;
      zoomAt(scale * factor, (now.x + other.x) / 2, (now.y + other.y) / 2);
    } else if (scale > 1) {
      x += dx;
      y += dy;
      hold();
    } else if (!pinched) slide += dx;
    points.set(e.pointerId, now);
  }

  function up(e: PointerEvent) {
    if (!points.delete(e.pointerId) || points.size) return;
    moving = false;
    const far = Math.abs(slide);
    const quick = far > 40 && e.timeStamp - start.time < 300;
    if (far > width / 4 || quick) step(slide < 0 ? 1 : -1);
    slide = 0;
    if (travelled < 12 && !pinched) tap(e);
  }

  function tap(e: PointerEvent) {
    const at = middle(e);
    clearTimeout(tapTimer);
    if (e.timeStamp - lastTap.time < 300 && Math.hypot(at.x - lastTap.x, at.y - lastTap.y) < 40) {
      lastTap.time = 0;
      if (scale > 1) {
        scale = 1;
        x = y = 0;
      } else zoomAt(2.5, at.x, at.y);
      return;
    }
    lastTap = { time: e.timeStamp, ...at };
    tapTimer = window.setTimeout(() => (bare = !bare), 300);
  }

  // Swiping sideways on a long picture still goes to the next one
  let from = { x: 0, y: 0 };
  const touched = (e: TouchEvent) => (from = { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY });
  function lifted(e: TouchEvent) {
    const dx = e.changedTouches[0].clientX - from.x;
    const dy = e.changedTouches[0].clientY - from.y;
    if (zoom === 1 && !e.touches.length && Math.abs(dx) > width / 4 && Math.abs(dx) > 2 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
  }

  function rotate() {
    turn = (turn + 90) % 360;
    scale = 1;
    x = y = 0;
  }
</script>

<div class="stage" bind:clientWidth={width} bind:clientHeight={height}>
  {#if tall}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="long" onclick={() => (bare = !bare)} ontouchstart={touched} ontouchend={lifted} {@attach pinch({ get: () => zoom, set: (z) => { zoom = z; }, min: 1, max: 5 })}>
      <div style:width="{zoom * 100}%"><img src={docUrl(shown)} alt={shown.name} /></div>
    </div>
  {:else}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="surface" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
    {#key shown.id}
      {#if broken}
        <div class="waiting">This picture could not be shown. It may be damaged.</div>
      {:else}
        <img
          src={docUrl(shown)}
          alt={shown.name}
          draggable="false"
          class={{ easing: !moving }}
          style:width="{side ? height : width}px"
          style:height="{side ? width : height}px"
          style:transform="translate(-50%, -50%) translate({x + slide}px, {y}px) scale({scale}) rotate({turn}deg)"
          onload={(e) => (natural = { w: (e.currentTarget as HTMLImageElement).naturalWidth, h: (e.currentTarget as HTMLImageElement).naturalHeight })}
          onerror={() => (broken = true)}
        />
      {/if}
    {/key}
  </div>
  {/if}
  {#if !bare}
    <div class="chrome">
      <TopBar name={shown.name} {detail} {onback} shared={shown.id}>
        {#if !tall}
          <button class="icon-btn" aria-label="Rotate" onclick={rotate}><Icon name="rotate" /></button>
        {/if}
      </TopBar>
    </div>
  {/if}
</div>

<style>
  .surface { position: absolute; inset: 0; overflow: hidden; touch-action: none; }
  .long { position: absolute; inset: 0; overflow: auto; touch-action: pan-x pan-y; }
  .long div { margin: 0 auto; }
  .long img { display: block; width: 100%; }
  .surface img { position: absolute; left: 50%; top: 50%; object-fit: contain; }
  .surface .easing { transition: transform 0.15s ease-out; }
  .chrome { position: absolute; inset: 0 0 auto; }
  .chrome :global(header) { background: var(--glass); }
</style>
