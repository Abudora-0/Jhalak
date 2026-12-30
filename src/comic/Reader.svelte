<script lang="ts">
  import { convertFileSrc, invoke } from '@tauri-apps/api/core';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { onMount, tick, untrack } from 'svelte';
  import { folderOf, nameOf, siblings, type OpenFile } from '../lib/file';
  import Icon from '../lib/Icon.svelte';
  import type { IconName } from '../lib/icons';
  import { opened, reached } from '../lib/library';
  import { recent } from '../lib/recent';
  import TitleBar from '../lib/TitleBar.svelte';
  import { useTab } from '../lib/tabs.svelte';
  import Toast from '../lib/Toast.svelte';
  import { pinch, zoomFactor } from '../lib/zoom';
  import { offsets, pageAt, spreadOf, spreads, viewFor, type Fit, type Mode, type Page, type View } from './layout';

  let { file }: { file: OpenFile } = $props();

  const win = getCurrentWindow();
  const tab = useTab();
  const views = recent<View>('comic-view');
  const places = recent<{ page: number; at: number }>('comic-page');
  const modes: [Mode, IconName, string][] = [['strip', 'strip', 'Strip'], ['page', 'onePage', 'Page'], ['double', 'twoPages', 'Two pages']];
  const papers: View['paper'][] = ['black', 'grey', 'white'];
  const gaps = [[0, 'None'], [12, 'Small'], [32, 'Wide']] as const;

  let path = $state(untrack(() => file.path));
  let pages = $state.raw<Page[]>([]);
  let view = $state<View>(viewFor([]));
  let current = $state(0);
  let area = $state({ w: 0, h: 0 });
  let top = $state(0);
  let failure = $state('');
  let ended = $state(false);
  let full = $state(false);
  let auto = $state(false);
  let menu = $state(false);
  let awake = $state(true);
  let over = $state(false);
  let scroller = $state<HTMLDivElement>();
  let toast: Toast;
  // Where the reader is, kept through zoom, mode and window changes
  let anchor = { page: 0, at: 0 };
  let sleep = 0;
  let turned = 0;

  const count = $derived(pages.length);
  const strip = $derived(view.mode === 'strip');
  const chrome = $derived(awake || menu || over);
  const url = (i: number) => `${convertFileSrc(path, 'comic')}?p=${i}`;

  const column = $derived(Math.round((view.fit === 'width' ? area.w : Math.min(area.w, 760)) * view.zoom));
  const tops = $derived(offsets(pages, column, view.gap));
  const first = $derived(pageAt(tops, top - area.h));
  const last = $derived(pageAt(tops, top + area.h * 3));

  const groups = $derived(view.mode === 'double' ? spreads(pages, view.cover) : pages.map((_, i) => [i]));
  const group = $derived(groups[spreadOf(groups, current)] ?? []);
  const height = $derived.by(() => {
    const ratio = group.reduce((sum, i) => sum + pages[i][0] / pages[i][1], 0);
    const fitted = { page: Math.min(area.h, area.w / ratio), width: area.w / ratio, height: area.h }[view.fit];
    return Math.floor(fitted * view.zoom) || 0;
  });

  async function load(target: string, start?: number) {
    failure = '';
    ended = false;
    auto = false;
    try {
      const shapes = await invoke<Page[]>('open_comic', { path: target });
      const saved = places.get(target);
      path = target;
      view = viewFor(shapes, views.get(target), views.get(folderOf(target)));
      current = Math.min(start ?? saved?.page ?? 0, shapes.length - 1);
      anchor = { page: current, at: start === undefined ? (saved?.at ?? 0) : 0 };
      pages = shapes;
      await tick();
      restore();
    } catch (why) {
      path = target;
      pages = [];
      failure = String(why);
    }
  }

  function restore() {
    if (!scroller) return;
    if (!strip) return void (scroller.scrollTop = 0);
    const { page, at } = anchor;
    if (page < count) scroller.scrollTop = tops[page] + at * (tops[page + 1] - tops[page]);
    top = scroller.scrollTop;
  }

  // A new layout moves every page, so go back to the same spot
  $effect(() => {
    void [tops, view.mode, scroller];
    untrack(restore);
  });

  function onscroll() {
    if (!strip || !scroller || !column) return;
    top = scroller.scrollTop;
    const bottom = top + scroller.clientHeight >= scroller.scrollHeight - 2;
    current = bottom ? count - 1 : pageAt(tops, top + area.h * 0.4);
    const page = pageAt(tops, top);
    anchor = { page, at: (top - tops[page]) / (tops[page + 1] - tops[page]) };
  }

  function keep() {
    if (!count) return;
    places.set(path, anchor);
    reached(path, Math.max(current, strip ? 0 : (group.at(-1) ?? 0)) + 1, count);
  }
  $effect(() => {
    void current;
    const timer = setTimeout(() => untrack(keep), 500);
    return () => clearTimeout(timer);
  });

  function go(page: number) {
    current = Math.min(count - 1, Math.max(0, page));
    anchor = { page: current, at: 0 };
    ended = false;
    tick().then(restore);
  }

  function turn(step: 1 | -1) {
    if (strip) return go(current + step);
    if (ended) {
      if (step > 0) chapter(1);
      else ended = false;
      return;
    }
    const at = spreadOf(groups, current) + step;
    if (at >= groups.length) ended = true;
    else if (at < 0) toast.show('This is the first page. B opens the chapter before.');
    else go(groups[at][0]);
  }

  /** Scrolls by part of the window, and turns the page once there is nothing left to scroll. */
  function readOn(step: 1 | -1, share = 0.85) {
    if (!scroller) return;
    const room = step > 0 ? scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop : scroller.scrollTop;
    if (room > 1) scroller.scrollBy({ top: step * scroller.clientHeight * share, behavior: share > 0.5 ? 'smooth' : 'auto' });
    else if (!strip) turn(step);
    else if (step > 0) chapter(1);
  }

  async function chapter(step: 1 | -1) {
    const { paths, index } = await siblings(path);
    const next = paths[index + step];
    if (!next) return toast.show(step > 0 ? 'This is the last chapter in the folder' : 'This is the first chapter in the folder');
    keep();
    await load(next, step > 0 ? 0 : undefined);
    tab.showing(next);
    opened(next, 'comic');
    toast.show(nameOf(next));
  }

  function change(patch: Partial<View>) {
    view = { ...view, ...patch };
    views.set(path, view);
    views.set(folderOf(path), view);
  }
  const zoomBy = (factor: number) => change({ zoom: Math.min(3, Math.max(0.4, Math.round(view.zoom * factor * 100) / 100)) });
  const setMode = (mode: Mode) => {
    anchor = { page: current, at: 0 };
    ended = false;
    auto = false;
    change({ mode, zoom: 1, fit: 'page' });
  };
  const fits = $derived<[Fit, string][]>(strip ? [['page', 'Column'], ['width', 'Full width']] : [['page', 'Page'], ['width', 'Width'], ['height', 'Height']]);
  const nextFit = () => change({ fit: fits[(fits.findIndex(([f]) => f === view.fit) + 1) % fits.length][0] });

  async function toggleFull() {
    full = !(await win.isFullscreen());
    await win.setFullscreen(full);
  }

  function wake() {
    awake = true;
    clearTimeout(sleep);
    sleep = window.setTimeout(() => (awake = false), 2500);
  }

  function onclick(e: MouseEvent) {
    if ((e.target as Element).closest('button')) return;
    if (menu) return void (menu = false);
    const side = e.clientX / window.innerWidth;
    if (strip || (side > 0.33 && side < 0.67)) {
      if (awake) awake = false;
      else wake();
    } else turn(side < 0.5 === view.rtl ? 1 : -1);
  }

  function onwheel(e: WheelEvent) {
    if (e.ctrlKey) {
      e.preventDefault();
      zoomBy(zoomFactor(e));
    } else if (!strip && scroller) {
      const down = e.deltaY > 0;
      const room = down ? scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop : scroller.scrollTop;
      // One turn for each flick of the wheel
      if (room > 1 || e.timeStamp - turned < 300) return;
      turned = e.timeStamp;
      turn(down ? 1 : -1);
    }
  }

  $effect(() => {
    const box = scroller;
    if (!auto || !strip || !box || !tab.active) return;
    let then = performance.now();
    let y = box.scrollTop;
    let frame = requestAnimationFrame(function step(now) {
      // Carry on from wherever the reader scrolled to by hand
      if (Math.abs(box.scrollTop - y) > 2) y = box.scrollTop;
      y += (untrack(() => view.speed) * (now - then)) / 1000;
      then = now;
      box.scrollTop = y;
      if (y >= box.scrollHeight - box.clientHeight) auto = false;
      else frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  });

  // The next page is fetched ahead, so turning shows it at once
  $effect(() => {
    if (strip) return;
    for (const i of groups[spreadOf(groups, current) + 1] ?? []) new Image().src = url(i);
  });

  function onkeydown(e: KeyboardEvent) {
    if (!tab.active || e.ctrlKey || e.altKey) return;
    const el = e.target as HTMLElement;
    if (el.matches?.('button') && (e.key === ' ' || e.key === 'Enter')) return;
    if (el.matches?.('input') && e.key.startsWith('Arrow')) return;
    const forward = view.rtl && !strip ? 'ArrowLeft' : 'ArrowRight';
    const keys: Record<string, () => void> = {
      ArrowLeft: () => turn(forward === 'ArrowLeft' ? 1 : -1), ArrowRight: () => turn(forward === 'ArrowRight' ? 1 : -1),
      ArrowDown: () => readOn(1, 0.15), ArrowUp: () => readOn(-1, 0.15),
      ' ': () => readOn(e.shiftKey ? -1 : 1), PageDown: () => readOn(1), PageUp: () => readOn(-1),
      Home: () => go(0), End: () => go(count - 1),
      '1': () => setMode('strip'), '2': () => setMode('page'), '3': () => setMode('double'),
      d: () => change({ rtl: !view.rtl }), w: nextFit,
      '+': () => zoomBy(1.15), '=': () => zoomBy(1.15), '-': () => zoomBy(1 / 1.15), '0': () => change({ zoom: 1 }),
      a: () => { if (strip) auto = !auto; },
      '[': () => change({ speed: Math.max(30, view.speed - 30) }), ']': () => change({ speed: Math.min(600, view.speed + 30) }),
      b: () => chapter(-1), n: () => chapter(1),
      f: toggleFull, F11: toggleFull,
      Escape: () => { if (menu) menu = false; else if (auto) auto = false; else if (full) toggleFull(); },
    };
    const run = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (run) { e.preventDefault(); run(); }
  }

  onMount(() => {
    load(path);
    wake();
    const unguard = tab.guard(keep);
    return () => { clearTimeout(sleep); unguard(); };
  });
</script>

<svelte:window {onkeydown} />

{#if !full}<TitleBar name={nameOf(path)} detail={count ? `${current + 1} of ${count}` : ''} />{/if}
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="reader {view.paper}" style:--light="{view.light}%" onpointermove={wake}>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class={['scroll', { still: !chrome }]} bind:this={scroller} bind:clientWidth={area.w} bind:clientHeight={area.h} {onscroll} {onwheel} {onclick} {@attach pinch(zoomBy)}>
    {#if failure}
      <p class="note">{failure}</p>
    {:else if strip}
      <div class="column" style:width="{column}px">
        {#each pages as _, i (i)}
          <div class="slot" style:height="{tops[i + 1] - tops[i] - view.gap}px" style:margin-bottom="{view.gap}px">
            {#if i >= first && i <= last}<img src={url(i)} alt="Page {i + 1}" draggable="false" decoding="async" />{/if}
          </div>
        {/each}
        {#if count}
          <div class="end">
            <p>End of {nameOf(path)}</p>
            <button onclick={() => chapter(-1)}>Chapter before</button>
            <button class="main" onclick={() => chapter(1)}>Next chapter</button>
          </div>
        {/if}
      </div>
    {:else if ended}
      <div class="end alone">
        <p>End of {nameOf(path)}</p>
        <button onclick={() => (ended = false)}>Stay here</button>
        <button class="main" onclick={() => chapter(1)}>Next chapter</button>
      </div>
    {:else}
      <div class={['spread', { rtl: view.rtl }]}>
        {#each group as i (`${path} ${i}`)}
          <img src={url(i)} alt="Page {i + 1}" draggable="false" style:height="{height}px" style:width="{(height * pages[i][0]) / pages[i][1]}px" />
        {/each}
      </div>
    {/if}
  </div>

  {#if count}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class={['bar', 'glass', { away: !chrome }]} onpointerenter={() => (over = true)} onpointerleave={() => (over = false)}>
      <div class="row">
        <button class="icon-btn" aria-label="Chapter before" title="Chapter before (B)" onclick={() => chapter(-1)}><Icon name="previous" /></button>
        <input class="seek" type="range" aria-label="Page" min="1" max={count} value={current + 1} dir={view.rtl && !strip ? 'rtl' : 'ltr'}
          style:--fill="{count > 1 ? (current / (count - 1)) * 100 : 100}%" oninput={(e) => go(e.currentTarget.valueAsNumber - 1)} />
        <span class="number">{current + 1} / {count}</span>
        <button class="icon-btn" aria-label="Next chapter" title="Next chapter (N)" onclick={() => chapter(1)}><Icon name="next" /></button>
      </div>
      <div class="row tools">
        <div class="set" role="group" aria-label="How pages are shown">
          {#each modes as [mode, icon, label], i (mode)}
            <button class={{ on: view.mode === mode }} aria-pressed={view.mode === mode} title="{label} ({i + 1})" onclick={() => setMode(mode)}>
              <Icon name={icon} size={18} /><span>{label}</span>
            </button>
          {/each}
        </div>
        {#if strip}
          <button class={['icon-btn', { on: auto }]} aria-label="Scroll by itself" aria-pressed={auto} title="Scroll by itself (A)" onclick={() => (auto = !auto)}>
            <Icon name={auto ? 'pause' : 'play'} />
          </button>
        {:else}
          <button class="word" title="Reading direction (D)" onclick={() => change({ rtl: !view.rtl })}>{view.rtl ? 'Right to left' : 'Left to right'}</button>
        {/if}
        <button class="icon-btn" aria-label="Zoom out" title="Zoom out (-)" onclick={() => zoomBy(1 / 1.15)}><Icon name="minus" /></button>
        <button class="word percent" title="Back to 100% (0)" onclick={() => change({ zoom: 1 })}>{Math.round(view.zoom * 100)}%</button>
        <button class="icon-btn" aria-label="Zoom in" title="Zoom in (+)" onclick={() => zoomBy(1.15)}><Icon name="plus" /></button>
        <button class={['icon-btn', { on: menu }]} aria-label="Reading options" aria-expanded={menu} title="Reading options" onclick={() => (menu = !menu)}><Icon name="sliders" /></button>
        <button class="icon-btn" aria-label="Full screen" title="Full screen (F)" onclick={toggleFull}><Icon name="fullscreen" /></button>
      </div>

      {#if menu}
        <div class="options" role="group" aria-label="Reading options">
          <div class="option"><span>Fit (W)</span>
            <div class="set">{#each fits as [fit, label] (fit)}<button class={{ on: view.fit === fit }} aria-pressed={view.fit === fit} onclick={() => change({ fit, zoom: 1 })}>{label}</button>{/each}</div>
          </div>
          {#if strip}
            <div class="option"><span>Space between</span>
              <div class="set">{#each gaps as [gap, label] (gap)}<button class={{ on: view.gap === gap }} aria-pressed={view.gap === gap} onclick={() => change({ gap })}>{label}</button>{/each}</div>
            </div>
            <div class="option"><span>Scroll speed</span>
              <div class="step">
                <button aria-label="Slower" onclick={() => change({ speed: Math.max(30, view.speed - 30) })}><Icon name="minus" size={16} /></button>
                <output>{view.speed / 30}</output>
                <button aria-label="Faster" onclick={() => change({ speed: Math.min(600, view.speed + 30) })}><Icon name="plus" size={16} /></button>
              </div>
            </div>
          {/if}
          {#if view.mode === 'double'}
            <div class="option"><span>Cover on its own</span>
              <div class="set">{#each [true, false] as cover (cover)}<button class={{ on: view.cover === cover }} aria-pressed={view.cover === cover} onclick={() => change({ cover })}>{cover ? 'Yes' : 'No'}</button>{/each}</div>
            </div>
          {/if}
          <div class="option"><span>Background</span>
            <div class="set">{#each papers as paper (paper)}<button class={['name', { on: view.paper === paper }]} aria-pressed={view.paper === paper} onclick={() => change({ paper })}>{paper}</button>{/each}</div>
          </div>
          <div class="option"><span>Page light</span>
            <div class="step">
              <button aria-label="Darker pages" onclick={() => change({ light: Math.max(30, view.light - 10) })}><Icon name="minus" size={16} /></button>
              <output>{view.light}%</output>
              <button aria-label="Brighter pages" onclick={() => change({ light: Math.min(100, view.light + 10) })}><Icon name="plus" size={16} /></button>
            </div>
          </div>
        </div>
      {/if}
    </div>
  {/if}
</div>
<Toast bind:this={toast} />

<style>
  .reader { flex: 1; min-height: 0; position: relative; container-type: inline-size; }
  .black { background: #000; }
  .grey { background: #2a2733; }
  .white { background: #fff; color: #1b0f31; }
  /* The gutter is always there, so the measured width does not include a scrollbar */
  .scroll { position: absolute; inset: 0; overflow: auto; scrollbar-gutter: stable; display: flex; overflow-anchor: none; }
  .still { cursor: none; }
  .column { flex: none; margin: 0 auto; height: fit-content; }
  .slot img { display: block; width: 100%; height: 100%; filter: brightness(var(--light)); }
  .spread { margin: auto; display: flex; }
  .spread.rtl { flex-direction: row-reverse; }
  .spread img { flex: none; filter: brightness(var(--light)); }
  .note { margin: auto; max-width: 80%; text-align: center; }
  .end { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; padding: 40px 16px 160px; }
  .end p { width: 100%; margin: 0 0 8px; text-align: center; overflow-wrap: anywhere; }
  .end.alone { margin: auto; padding: 16px; }
  .end button { height: 44px; padding: 0 18px; border: 1px solid var(--line-strong); border-radius: 12px; background: transparent; font-weight: 500; }
  .end button.main { border-color: transparent; background: var(--accent); color: var(--on-accent); }

  .bar {
    position: absolute; left: 50%; bottom: 14px; translate: -50% 0; width: min(760px, calc(100% - 28px));
    display: flex; flex-direction: column; gap: 6px; padding: 8px 12px; border-radius: 20px; color: var(--text); transition: opacity 0.2s;
  }
  .away { opacity: 0; pointer-events: none; }
  .row { display: flex; align-items: center; gap: 6px; }
  .tools { justify-content: center; flex-wrap: wrap; }
  .number { min-width: 76px; text-align: center; font-size: 13px; font-variant-numeric: tabular-nums; }
  .seek { flex: 1; min-width: 0; appearance: none; height: 28px; margin: 0; background: transparent; cursor: pointer; }
  .seek::-webkit-slider-runnable-track { height: 6px; border-radius: 3px; background: linear-gradient(to right, var(--accent) var(--fill), var(--chip) var(--fill)); }
  .seek[dir='rtl']::-webkit-slider-runnable-track { background: linear-gradient(to left, var(--accent) var(--fill), var(--chip) var(--fill)); }
  .seek::-webkit-slider-thumb { appearance: none; width: 16px; height: 16px; margin-top: -5px; border-radius: 50%; background: #fff; }
  .set { display: flex; gap: 2px; padding: 2px; border-radius: 12px; background: var(--chip); }
  .set button { height: 36px; padding: 0 12px; display: inline-flex; align-items: center; gap: 6px; border: 0; border-radius: 10px; background: transparent; font-size: 13px; }
  .set button.on { background: var(--accent); color: var(--on-accent); }
  .name { text-transform: capitalize; }
  .word { height: 44px; padding: 0 12px; border: 0; border-radius: 12px; background: transparent; font-size: 13px; }
  .word:hover { background: color-mix(in srgb, currentColor 12%, transparent); }
  .percent { min-width: 56px; padding: 0; font-variant-numeric: tabular-nums; }
  .options {
    position: absolute; right: 0; bottom: calc(100% + 8px); width: min(400px, 100%); max-height: calc(100cqh - 160px); overflow-y: auto;
    padding: 10px 14px; border: 1px solid var(--glass-line); border-radius: 16px; background: var(--panel);
  }
  .option { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 6px 0; font-size: 13px; }
  .step { display: flex; align-items: center; gap: 4px; }
  .step button { width: 36px; height: 36px; display: grid; place-items: center; border: 0; border-radius: 10px; background: var(--chip); }
  .step output { min-width: 48px; text-align: center; font-variant-numeric: tabular-nums; }
  @container (max-width: 720px) { .tools .set span { display: none; } }
</style>
