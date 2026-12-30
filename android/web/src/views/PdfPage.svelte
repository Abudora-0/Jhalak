<script lang="ts">
  import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
  import { TextLayer } from 'pdfjs-dist/legacy/build/pdf.mjs';

  let { pdf, number, scale, near, size, onsize }: {
    pdf: PDFDocumentProxy;
    number: number;
    scale: number;
    /** Only pages near the screen hold a picture, to spare memory. */
    near: boolean;
    size: { w: number; h: number };
    onsize: (w: number, h: number) => void;
  } = $props();

  const MOST_PIXELS = 3500 * 3500;

  let paper: HTMLElement;

  $effect(() => {
    const at = scale;
    if (!near) {
      paper.replaceChildren();
      return;
    }
    let task: RenderTask | undefined;
    let text: InstanceType<typeof TextLayer> | undefined;
    let stale = false;
    (async () => {
      // A page already drawn is stretched meanwhile, so steps of zoom cost nothing
      if (paper.firstChild) await new Promise((done) => setTimeout(done, 180));
      if (stale) return;
      const page = await pdf.getPage(number);
      if (stale) return;
      const viewport = page.getViewport({ scale: at });
      const own = page.getViewport({ scale: 1 });
      onsize(own.width, own.height);
      const density = Math.min(window.devicePixelRatio, Math.sqrt(MOST_PIXELS / (viewport.width * viewport.height)));
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width * density);
      canvas.height = Math.floor(viewport.height * density);
      task = page.render({ canvas, viewport, transform: density === 1 ? undefined : [density, 0, 0, density, 0, 0] });
      await task.promise;
      const words = document.createElement('div');
      words.className = 'textLayer';
      words.dataset.mainRotation = String(viewport.rotation);
      text = new TextLayer({ textContentSource: page.streamTextContent(), container: words, viewport });
      if (stale) return;
      // Swapped in only when ready, so zooming never shows a blank page
      paper.replaceChildren(canvas, words);
      await text.render();
      words.dataset.ready = ''; // the find bar waits for this
    })().catch(() => {}); // cancelled because the page moved away or the zoom changed
    return () => {
      stale = true;
      task?.cancel();
      text?.cancel();
    };
  });
</script>

<div class="page" bind:this={paper} style:width="{size.w * scale}px" style:height="{size.h * scale}px" style:--total-scale-factor={scale}></div>

<style>
  .page { position: relative; margin: 0 auto; background: #fff; box-shadow: 0 4px 18px rgba(27, 15, 49, 0.16); overflow: hidden; }
  .page :global(canvas) { display: block; width: 100%; height: 100%; }
  /* The real text over the page picture, so it can be selected (rules from PDF.js) */
  .page :global(.textLayer) {
    --min-font-size: 1;
    --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size));
    --min-font-size-inv: calc(1 / var(--min-font-size));
    position: absolute; inset: 0; overflow: clip; line-height: 1; text-align: initial; transform-origin: 0 0;
    text-size-adjust: none; forced-color-adjust: none;
  }
  .page :global(.textLayer[data-main-rotation='90']) { transform: rotate(90deg) translateY(-100%); }
  .page :global(.textLayer[data-main-rotation='180']) { transform: rotate(180deg) translate(-100%, -100%); }
  .page :global(.textLayer[data-main-rotation='270']) { transform: rotate(270deg) translateX(-100%); }
  .page :global(.textLayer :is(span, br)) { color: transparent; position: absolute; white-space: pre; transform-origin: 0% 0%; user-select: text; }
  .page :global(.textLayer > :not(.markedContent)), .page :global(.textLayer .markedContent span:not(.markedContent)) {
    --font-height: 0;
    --scale-x: 1;
    --rotate: 0deg;
    font-size: calc(var(--text-scale-factor) * var(--font-height));
    transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv));
  }
  .page :global(.textLayer .markedContent) { display: contents; }
  .page :global(.textLayer ::selection) { background: rgba(91, 63, 209, 0.3); color: transparent; }
</style>
