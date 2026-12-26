<script lang="ts">
  import type { PDFDocumentProxy } from 'pdfjs-dist';
  import { getDocument, GlobalWorkerOptions, PasswordResponses } from 'pdfjs-dist/legacy/build/pdf.mjs';
  import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
  import { onMount } from 'svelte';
  import { ask, say } from '../lib/dialog.svelte';
  import { bytesOf, type Doc } from '../lib/native';
  import { pinch } from '../lib/pinch';
  import TopBar from '../lib/TopBar.svelte';
  import PdfPage from './PdfPage.svelte';

  let { doc, onback }: { doc: Doc; onback: () => void } = $props();

  GlobalWorkerOptions.workerSrc = worker;
  const assets = new URL('pdfjs/', location.href).href;
  const GAP = 10;

  let pdf = $state.raw<PDFDocumentProxy | null>(null);
  let sizes = $state<{ w: number; h: number }[]>([]);
  let near = $state<boolean[]>([]);
  let failure = $state('');
  let zoom = $state(1);
  let width = $state(0);
  let page = $state(1);
  let box = $state<HTMLElement>();

  // At zoom 1 the widest page fills the screen
  const scale = $derived.by(() => {
    const widest = Math.max(0, ...sizes.map((s) => s.w));
    return widest && width ? ((width - 2 * GAP) / widest) * zoom : 0;
  });

  // Where each file was left
  const place = () => `pdf:${doc.name}:${doc.size}`;

  onMount(() => {
    let closed = false;
    let task: ReturnType<typeof getDocument> | undefined;
    (async () => {
      const data = new Uint8Array(await bytesOf(doc));
      task = getDocument({
        data,
        cMapUrl: `${assets}cmaps/`,
        standardFontDataUrl: `${assets}standard_fonts/`,
        wasmUrl: `${assets}wasm/`,
        iccUrl: `${assets}iccs/`,
        enableXfa: false,
      });
      task.onPassword = async (update: (password: string) => void, reason: number) => {
        const password = await ask({
          title: reason === PasswordResponses.INCORRECT_PASSWORD ? 'Wrong password' : 'This PDF is locked',
          body: 'Type its password to open it.',
          field: { type: 'password' },
          choices: [{ label: 'Open', value: 'ok', look: 'main' }],
        });
        if (password === null) onback();
        else update(password);
      };
      const opened = await task.promise;
      const first = (await opened.getPage(1)).getViewport({ scale: 1 });
      if (closed) return;
      // Pages are taken to be like the first until each one is drawn
      sizes = Array.from({ length: opened.numPages }, () => ({ w: first.width, h: first.height }));
      pdf = opened;
      const last = Number(localStorage.getItem(place()) ?? 1);
      if (last > 1) requestAnimationFrame(() => requestAnimationFrame(() => go(last)));
    })().catch((e) => {
      if (!closed) failure = `This PDF could not be opened. ${e.message}`;
    });
    return () => {
      closed = true;
      task?.destroy();
    };
  });

  let watcher: IntersectionObserver | undefined;
  function watch(element: HTMLElement) {
    watcher ??= new IntersectionObserver(
      (entries) => entries.forEach((e) => (near[Number((e.target as HTMLElement).dataset.i)] = e.isIntersecting)),
      { root: box, rootMargin: '100% 0px' },
    );
    watcher.observe(element);
    return () => watcher?.unobserve(element);
  }

  const holders = () => box!.querySelectorAll<HTMLElement>('[data-i]');

  function onscroll() {
    const middle = box!.scrollTop + box!.clientHeight / 2;
    const all = holders();
    let low = 0;
    let high = all.length - 1;
    while (low < high) {
      const half = (low + high) >> 1;
      if (all[half].offsetTop + all[half].offsetHeight < middle) low = half + 1;
      else high = half;
    }
    page = low + 1;
    localStorage.setItem(place(), String(page));
  }

  function go(to: number) {
    const target = holders()[to - 1];
    if (target) box!.scrollTop = target.offsetTop - GAP;
  }

  async function jump() {
    const typed = await ask({
      title: 'Go to page',
      body: `1 to ${pdf!.numPages}`,
      field: { type: 'text', numbers: true },
      choices: [{ label: 'Go', value: 'go', look: 'main' }],
    });
    if (typed === null) return;
    const to = Number(typed);
    if (Number.isInteger(to) && to >= 1 && to <= pdf!.numPages) go(to);
    else say(`There is no page ${typed}`, true);
  }
</script>

<TopBar name={doc.name} detail={pdf ? `${pdf.numPages} ${pdf.numPages === 1 ? 'page' : 'pages'}` : ''} {onback} />
<div class="stage">
  {#if failure}
    <div class="waiting">{failure}</div>
  {:else if !pdf}
    <div class="waiting">Opening…</div>
  {/if}
  <div class="scroller" bind:this={box} bind:clientWidth={width} {onscroll} {@attach pinch({ get: () => zoom, set: (z) => { zoom = z; }, min: 1, max: 5 })}>
    <div class="pages" style:gap="{GAP}px" style:padding="{GAP}px">
      {#if pdf && scale}
        {#each sizes as size, i (i)}
          <div data-i={i} {@attach watch}>
            <PdfPage {pdf} number={i + 1} {scale} {size} near={!!near[i]} onsize={(w, h) => { if (size.w !== w || size.h !== h) sizes[i] = { w, h }; }} />
          </div>
        {/each}
      {/if}
    </div>
  </div>
  {#if pdf && pdf.numPages > 1}
    <button class="where" onclick={jump}>{page} / {pdf.numPages}</button>
  {/if}
</div>

<style>
  .pages { display: flex; flex-direction: column; width: max-content; min-width: 100%; }
  .where {
    position: absolute; bottom: 14px; left: 50%; translate: -50% 0; min-height: 36px; padding: 0 16px; border: 0; border-radius: 18px;
    background: rgba(27, 15, 49, 0.82); color: #fff; font-size: 13px; font-variant-numeric: tabular-nums;
  }
</style>
