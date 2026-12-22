<script lang="ts" module>
  export interface Chapter { time: number; title?: string }
</script>

<script lang="ts">
  import { clock } from './format';

  let { time, duration, cached, chapters, part, onseek }: {
    time: number; duration: number; cached: number; chapters: Chapter[]; part: { from: number; to: number | null } | null; onseek: (to: number, exact?: boolean) => void;
  } = $props();

  let hover = $state<{ x: number; at: number } | null>(null);
  let dragging = $state(false);
  let last = 0;

  const share = (t: number) => (duration ? Math.min(100, (t / duration) * 100) : 0);
  const chapterAt = (t: number) => chapters.findLast((c) => c.time <= t + 0.01)?.title;

  function locate(e: PointerEvent) {
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = Math.min(b.width, Math.max(0, e.clientX - b.left));
    return { x, at: (x / b.width) * duration };
  }
  function onpointerdown(e: PointerEvent) {
    if (e.button !== 0 || !duration) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragging = true;
    hover = locate(e);
    onseek(hover.at, false);
  }
  function onpointermove(e: PointerEvent) {
    hover = locate(e);
    // mpv only needs a few positions a second while dragging
    if (dragging && performance.now() - last > 60) { last = performance.now(); onseek(hover.at, false); }
  }
  function onpointerup(e: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    onseek(locate(e).at);
  }
</script>

<div class="line">
  <span id="time">{clock(time)}</span>
  <div class="track" role="slider" tabindex="0" aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(time)} aria-valuetext={clock(time)}
    {onpointerdown} {onpointermove} {onpointerup} onpointerleave={() => { if (!dragging) hover = null; }}>
    <div class="rail">
      <div class="cached" style:width="{share(cached)}%"></div>
      <div class="done" style:width="{share(time)}%"></div>
      {#each chapters as c (c.time)}{#if c.time > 0.5}<i style:left="{share(c.time)}%"></i>{/if}{/each}
    </div>
    {#if part}<div class="part" style:left="{share(part.from)}%" style:width="{part.to === null ? 0 : share(part.to) - share(part.from)}%"></div>{/if}
    <div class="knob" style:left="{share(time)}%"></div>
    {#if hover && duration}<output style:left="{hover.x}px">{clock(hover.at)}{#if chapterAt(hover.at)}<b>{chapterAt(hover.at)}</b>{/if}</output>{/if}
  </div>
  <span>{clock(duration)}</span>
</div>

<style>
  .line { display: flex; align-items: center; gap: 14px; font-size: 13px; font-variant-numeric: tabular-nums; }
  /* Taller than the visible bar, so it is easy to hit */
  .track { flex: 1; position: relative; height: 24px; margin: -9px 0; cursor: pointer; touch-action: none; border-radius: 6px; }
  .track:focus-visible { outline: 3px solid var(--focus); }
  .rail { position: absolute; inset: 9px 0; border-radius: 3px; background: rgba(255, 255, 255, 0.22); overflow: hidden; }
  .cached, .done { position: absolute; inset: 0 auto 0 0; border-radius: 3px; background: rgba(255, 255, 255, 0.3); }
  .done { background: var(--accent); }
  i { position: absolute; top: 0; width: 3px; height: 6px; background: #1b0f31; }
  .part { position: absolute; top: 3px; height: 18px; min-width: 3px; border: solid #ffc3e1; border-width: 0 3px; border-radius: 3px; background: rgba(255, 195, 225, 0.28); pointer-events: none; }
  .knob { position: absolute; top: 4px; width: 16px; height: 16px; margin-left: -8px; border-radius: 50%; background: #fff; }
  output { position: absolute; bottom: 30px; transform: translateX(-50%); padding: 5px 10px; border-radius: 10px; background: #160c28; border: 1px solid var(--glass-line); white-space: nowrap; pointer-events: none; }
  output b { margin-left: 8px; font-weight: 400; opacity: 0.75; }
</style>
