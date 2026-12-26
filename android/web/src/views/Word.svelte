<script lang="ts">
  import { renderAsync } from 'docx-preview';
  import { onMount, tick } from 'svelte';
  import { textFinder } from '../lib/find';
  import { bytesOf, type Doc } from '../lib/native';
  import { pinch } from '../lib/pinch';
  import { remember, resume } from '../lib/place';
  import TopBar from '../lib/TopBar.svelte';

  let { doc, onback }: { doc: Doc; onback: () => void } = $props();

  let box = $state<HTMLElement>();
  let body = $state<HTMLElement>();
  let styles = $state<HTMLElement>();
  let waiting = $state(true);
  let failure = $state('');
  let fit = $state(1);
  let zoom = $state(1);
  const finder = textFinder(() => body);

  // Bullets name characters of the Symbol and Wingdings fonts, which Android does not have
  const bullets: Record<string, string> = { '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓', '\uf076': '❖', '\uf0a8': '□' };
  function readableBullets() {
    for (const style of styles!.querySelectorAll('style')) {
      const text = style.textContent!;
      const fixed = text.replace(/[\uf000-\uf0ff]/g, (c) => bullets[c] ?? '•');
      if (fixed !== text) style.textContent = fixed;
    }
  }

  // Pages keep their real width and are scaled to the screen as a whole
  function measure() {
    const widest = Math.max(...[...body!.querySelectorAll<HTMLElement>('section.docx')].map((s) => s.offsetWidth), 0);
    if (widest) fit = Math.min(1.5, (box!.clientWidth - 12) / widest);
  }

  onMount(() => {
    (async () => {
      await renderAsync(await bytesOf(doc), body!, styles!, {
        inWrapper: true,
        breakPages: true,
        useBase64URL: true,
        renderAltChunks: false, // embedded HTML stays out
      });
      readableBullets();
      waiting = false;
      measure();
      // the page is scaled on the next update, and only then has its real height
      await tick();
      resume(doc, box!);
    })().catch((e) => {
      waiting = false;
      failure = `This document could not be opened. It may be damaged or protected with a password. (${e.message})`;
    });
  });
</script>

<svelte:window onresize={() => !waiting && !failure && measure()} />

<TopBar name={doc.name} {onback} shared={doc.id} finder={waiting || failure ? undefined : finder} />
<div class="stage">
  <div bind:this={styles}></div>
  <div class="scroller" bind:this={box} {@attach remember(doc)} {@attach pinch({ get: () => zoom, set: (z) => { zoom = z; }, min: 1, max: 4 })}>
    <div class="pages" bind:this={body} style:zoom={fit * zoom}></div>
  </div>
  {#if waiting}<div class="waiting">Opening…</div>{/if}
  {#if failure}<div class="waiting">{failure}</div>{/if}
</div>

<style>
  .pages { width: max-content; min-width: 100%; user-select: text; }
  .pages :global(.docx-wrapper) { background: transparent; padding: 10px 6px 40px; gap: 10px; }
  .pages :global(.docx-wrapper > section.docx) { margin: 0; box-shadow: 0 6px 24px rgba(27, 15, 49, 0.14); color: #000; }
</style>
