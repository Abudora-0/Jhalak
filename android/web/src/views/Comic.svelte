<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import Icon from '../lib/Icon.svelte';
  import Menu from '../lib/Menu.svelte';
  import { comic, openPath, pageUrl, reading, type Chapter, type Comic, type Doc } from '../lib/native';
  import { viewer } from '../lib/open';
  import { pinch } from '../lib/pinch';
  import { later, readKey, setProgress } from '../lib/place';
  import TopBar from '../lib/TopBar.svelte';

  let { doc, onback }: { doc: Doc; onback: () => void } = $props();

  type Mode = 'strip' | 'rtl' | 'ltr';
  const modes: [Mode, string, string][] = [
    ['strip', 'Long strip', 'Webtoon, manhwa, manhua'],
    ['rtl', 'Manga', 'Pages, right to left'],
    ['ltr', 'Comic', 'Pages, left to right'],
  ];
  // Chapters of one series sit in one folder and are read the same way
  const series = untrack(() => `mode:${doc.path?.slice(0, doc.path.lastIndexOf('/')) ?? doc.name}`);

  let book = $state.raw<Comic | null>(null);
  let failure = $state('');
  let mode = $state<Mode>('strip');
  let page = $state(0); // may be one past the last: the end of the chapter
  let bars = $state(true);
  let menu = $state(false);
  let zoom = $state(1);
  let box = $state<HTMLElement>();
  let width = $state(0);
  let height = $state(0);
  const near = new SvelteSet<number>();
  let ready = false; // no saving before the old place is restored

  const total = $derived(book?.pages.length ?? 0);
  const shown = $derived(Math.min(page, total - 1));
  const backwards = $derived(mode === 'rtl');

  // Most pages far taller than wide means a webtoon cut into strips
  function looksLikeStrip(pages: Comic['pages']) {
    const shapes = pages.filter(([w, h]) => w > 0 && h > 0).map(([w, h]) => h / w).sort((a, b) => a - b);
    return (shapes[shapes.length >> 1] ?? 0) > 1.9;
  }

  /** A page too tall to fit the screen is read by scrolling it. */
  const long = ([w, h]: [number, number]) => w > 0 && h / w > (height / width) * 1.25;

  const holder = (n: number) => box?.querySelector<HTMLElement>(`[data-page="${n}"]`);

  // Written a moment after the scrolling, not on every step of it
  const write = later((of: Doc, at: string, done: number) => {
    localStorage.setItem(`comic:${readKey(of)}`, at);
    setProgress(of, done);
  });

  function save() {
    if (!ready || !total) return;
    const sheet = holder(shown);
    const part = mode === 'strip' && sheet ? Math.max(0, (box!.scrollTop - sheet.offsetTop) / sheet.offsetHeight) : 0;
    write(doc, `${shown}:${part.toFixed(3)}`, (shown + 1) / total);
  }

  function jump(to: number, part = 0) {
    if (!box) return;
    page = to;
    if (mode === 'strip') {
      const sheet = holder(to);
      if (sheet) box.scrollTop = sheet.offsetTop + part * sheet.offsetHeight;
    } else box.scrollLeft = (backwards ? -1 : 1) * to * box.clientWidth;
  }

  function track() {
    if (!ready || !box) return;
    let now: number;
    if (mode === 'strip') {
      const middle = box.scrollTop + box.clientHeight / 2;
      const sheets = box.querySelectorAll<HTMLElement>('[data-page]');
      let low = 0;
      let high = sheets.length - 1;
      while (low < high) {
        const half = (low + high + 1) >> 1;
        if (sheets[half].offsetTop <= middle) low = half;
        else high = half - 1;
      }
      now = box.scrollTop + box.clientHeight >= box.scrollHeight - 4 ? total - 1 : low;
    } else now = Math.round(Math.abs(box.scrollLeft) / box.clientWidth);
    if (now !== page && mode !== 'strip') zoom = 1;
    page = now;
    save();
  }

  const turn = (to: number) =>
    box?.scrollTo({ left: (backwards ? -1 : 1) * Math.max(0, Math.min(total, to)) * box.clientWidth, behavior: 'smooth' });

  // Only the pages around the screen are held in memory
  const watch = (root: HTMLElement) => {
    const seen = new IntersectionObserver(
      (changes) => {
        for (const change of changes) {
          const n = Number((change.target as HTMLElement).dataset.page);
          if (change.isIntersecting) near.add(n);
          else near.delete(n);
        }
      },
      { root, rootMargin: '250% 0px' },
    );
    root.querySelectorAll('[data-page]').forEach((sheet) => seen.observe(sheet));
    return () => {
      seen.disconnect();
      near.clear();
    };
  };

  const zooming = {
    get: () => zoom,
    set: async (to: number) => {
      zoom = to;
      await tick();
    },
    min: 1,
    max: 4,
  };

  /** Double tap: zoom in on that point, or back out. */
  async function magnify(area: HTMLElement, x: number, y: number) {
    const frame = area.getBoundingClientRect();
    const to = zoom > 1 ? 1 : 2;
    const factor = to / zoom;
    const left = (area.scrollLeft + x - frame.left) * factor - (x - frame.left);
    const top = (area.scrollTop + y - frame.top) * factor - (y - frame.top);
    zoom = to;
    await tick();
    area.scrollLeft = left;
    area.scrollTop = top;
  }

  let tapped = 0;
  let waiting = 0;
  function tap(e: MouseEvent) {
    const target = e.target as Element;
    if (target.closest('button')) return;
    // In page modes the sides turn the page
    const x = e.clientX / innerWidth;
    if (mode !== 'strip' && zoom === 1 && (x < 0.3 || x > 0.7)) {
      turn(page + ((x > 0.7) !== backwards ? 1 : -1));
      return;
    }
    clearTimeout(waiting);
    if (e.timeStamp - tapped < 300) {
      tapped = 0;
      const area = mode === 'strip' ? box : target.closest<HTMLElement>('.view');
      if (area) magnify(area, e.clientX, e.clientY);
      return;
    }
    tapped = e.timeStamp;
    waiting = window.setTimeout(() => (bars = !bars), 280);
  }

  async function choose(next: Mode) {
    menu = false;
    if (next === mode) return;
    const at = shown;
    ready = false;
    mode = next;
    zoom = 1;
    localStorage.setItem(series, next);
    if (next !== 'strip') localStorage.setItem('paged', next);
    await tick();
    jump(at);
    ready = true;
    save();
  }

  function chapter(to?: Chapter) {
    if (!to) return;
    const opened = openPath(to.path);
    if (opened && !('error' in opened)) viewer.show(opened);
  }

  async function start(read: Comic) {
    book = read;
    mode = (localStorage.getItem(series) as Mode | null) ?? (looksLikeStrip(read.pages) ? 'strip' : ((localStorage.getItem('paged') as Mode) ?? 'rtl'));
    await tick();
    const [at, part] = (localStorage.getItem(`comic:${readKey(doc)}`) ?? '0:0').split(':').map(Number);
    // A chapter that was finished starts over
    if (at < read.pages.length - 1) jump(at, part);
    ready = true;
    save();
  }

  // Turning the phone changes every size: stay on the same page
  let laidOut = 0;
  $effect(() => {
    if (!width || width === laidOut) return;
    const first = !laidOut;
    laidOut = width;
    if (!first && ready) requestAnimationFrame(() => jump(page));
  });

  onMount(() => {
    reading(true);
    let closed = false;
    comic(doc.id).then((read) => {
      if (closed) return;
      if ('error' in read) failure = read.error;
      else start(read);
    }).catch((e) => (failure = e.message));
    return () => {
      closed = true;
      write.now(); // leaving must not lose the last bit of scrolling
      clearTimeout(waiting);
      reading(false);
    };
  });
</script>

<div class="stage" bind:clientWidth={width} bind:clientHeight={height}>
  {#if failure}
    <div class="waiting">{failure}</div>
  {:else if !book}
    <div class="waiting">Opening…</div>
  {:else if mode === 'strip'}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="strip" bind:this={box} onscroll={track} onclick={tap} ontouchmove={() => (bars = false)} {@attach watch} {@attach pinch(zooming)}>
      <div class="column" style:width="calc(min(100%, 760px) * {zoom})">
        {#each book.pages as [w, h], i (i)}
          <div class="sheet" data-page={i} style:aspect-ratio={w > 0 ? `${w} / ${h}` : '2 / 3'}>
            {#if near.has(i)}<img src={pageUrl(doc, i)} alt="Page {i + 1}" />{/if}
          </div>
        {/each}
        {@render end()}
      </div>
    </div>
  {:else}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="pages" dir={mode === 'rtl' ? 'rtl' : 'ltr'} bind:this={box} onscroll={track} onclick={tap}>
      {#each book.pages as size, i (i)}
        <div class="slide" data-page={i} dir="ltr">
          {#if Math.abs(i - page) <= 2}
            {const by = $derived(i === page ? zoom : 1)}
            <div class={['view', { zoomed: by > 1 }]} {@attach pinch(zooming)}>
              <div class={['fit', { long: long(size) }]} style:width="{by * 100}%" style:height={long(size) ? undefined : `${by * 100}%`}>
                <img src={pageUrl(doc, i)} alt="Page {i + 1}" />
              </div>
            </div>
          {/if}
        </div>
      {/each}
      <div class="slide" dir="ltr">{@render end()}</div>
    </div>
  {/if}

  {#if bars || !book}
    <div class="top">
      <TopBar name={doc.name} detail={total ? `${shown + 1} of ${total}` : ''} {onback} shared={book && !book.folder ? doc.id : undefined}>
        {#if book}
          <button class="icon-btn" aria-label="Reading mode" onclick={() => (menu = true)}><Icon name="book" /></button>
        {/if}
      </TopBar>
    </div>
  {/if}
  {#if bars && book}
    <footer dir={backwards ? 'rtl' : 'ltr'}>
      <button class="icon-btn" aria-label="Previous chapter" disabled={!book.previous} onclick={() => chapter(book?.previous)}><Icon name={backwards ? 'next' : 'previous'} /></button>
      <input type="range" aria-label="Page" min="0" max={total - 1} value={shown} oninput={(e) => jump(Number(e.currentTarget.value))} />
      <span dir="ltr">{shown + 1}/{total}</span>
      <button class="icon-btn" aria-label="Next chapter" disabled={!book.next} onclick={() => chapter(book?.next)}><Icon name={backwards ? 'previous' : 'next'} /></button>
    </footer>
  {/if}
</div>

{#if menu}
  <Menu onclose={() => (menu = false)}>
    <p>Reading mode</p>
    {#each modes as [value, label, note] (value)}
      <button role="radio" aria-checked={mode === value} onclick={() => choose(value)}><span>{label}<small>{note}</small></span></button>
    {/each}
  </Menu>
{/if}

{#snippet end()}
  <div class="end">
    <p>End of {book?.folder ? 'this folder' : 'this file'}</p>
    {#if book?.next}
      <button class="btn main" onclick={() => chapter(book?.next)}>Next: {book.next.name}</button>
    {/if}
    <button class="btn" onclick={onback}>Close</button>
  </div>
{/snippet}

<style>
  .stage { background: #000; }
  .strip { position: absolute; inset: 0; overflow: auto; touch-action: pan-x pan-y; }
  .strip::-webkit-scrollbar, .pages::-webkit-scrollbar, .view::-webkit-scrollbar { display: none; }
  .column { position: relative; margin: 0 auto; }
  .sheet { width: 100%; }
  .sheet img { display: block; width: 100%; }

  .pages { position: absolute; inset: 0; display: flex; overflow-x: auto; overflow-y: hidden; scroll-snap-type: x mandatory; }
  .slide { position: relative; flex: 0 0 100%; height: 100%; scroll-snap-align: start; scroll-snap-stop: always; display: grid; place-content: center; }
  .view { position: absolute; inset: 0; overflow: auto; touch-action: pan-x pan-y; }
  .view.zoomed { overscroll-behavior: contain; }
  .fit { min-height: 100%; display: flex; align-items: center; }
  .fit img { display: block; width: 100%; height: 100%; object-fit: contain; }
  .fit.long img { height: auto; }

  .end { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 56px 24px 120px; text-align: center; color: #efeaff; }
  .end p { margin: 0; color: rgba(239, 234, 255, 0.64); }
  .end .btn { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .top { position: absolute; inset: 0 0 auto; }
  .top :global(header) { background: var(--glass); }
  /* The room below keeps the slider out of the strip where Android takes swipes to switch apps */
  footer { position: absolute; inset: auto 0 0; display: flex; align-items: center; gap: 6px; padding: 4px 4px 30px; background: var(--glass); }
  footer input { flex: 1; min-width: 0; }
  footer span { font-size: 12px; font-variant-numeric: tabular-nums; min-width: 4.5em; text-align: center; color: var(--muted); }
</style>
