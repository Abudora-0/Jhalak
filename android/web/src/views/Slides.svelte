<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { textFinder } from '../lib/find';
  import { bytesOf, type Doc } from '../lib/native';
  import { pinch } from '../lib/pinch';
  import { remember, resume } from '../lib/place';
  import { readDeck, type Deck } from '../lib/pptx';
  import TopBar from '../lib/TopBar.svelte';

  let { doc, onback }: { doc: Doc; onback: () => void } = $props();

  let deck = $state.raw<Deck | null>(null);
  let failure = $state('');
  let width = $state(0);
  let zoom = $state(1);
  let box = $state<HTMLElement>();
  let list = $state<HTMLElement>();
  let resumed = false;
  const finder = textFinder(() => list);

  const fit = $derived(deck && width ? (width - 16) / deck.width : 0);

  onMount(() => {
    let closed = false;
    (async () => {
      const read = await readDeck(await bytesOf(doc));
      if (closed) return read.dispose();
      deck = read;
    })().catch((e) => (failure = `This presentation could not be opened. It may be damaged or protected with a password. (${e.message})`));
    return () => {
      closed = true;
      deck?.dispose();
    };
  });

  // Back to where it was left, once the slides are on the page
  $effect(() => {
    if (!fit || !box || resumed) return;
    resumed = true;
    tick().then(() => resume(doc, box!));
  });

  const put = (slide: HTMLElement) => (node: HTMLElement) => node.append(slide);
</script>

<TopBar name={doc.name} detail={deck ? `${deck.slides.length} ${deck.slides.length === 1 ? 'slide' : 'slides'}` : ''} {onback} shared={doc.id} finder={deck ? finder : undefined} />
<div class="stage">
  {#if failure}
    <div class="waiting">{failure}</div>
  {:else if !deck}
    <div class="waiting">Opening…</div>
  {/if}
  <div class="scroller" bind:this={box} bind:clientWidth={width} {@attach remember(doc)} {@attach pinch({ get: () => zoom, set: (z) => { zoom = z; }, min: 1, max: 5 })}>
    <div class="slides" bind:this={list}>
      {#if deck && fit}
        {#each deck.slides as slide, i (i)}
          <figure>
            <div class="slide" style:zoom={fit * zoom} {@attach put(slide)}></div>
            <figcaption>{i + 1}</figcaption>
          </figure>
        {/each}
      {/if}
    </div>
  </div>
</div>

<style>
  .slides { width: max-content; min-width: 100%; padding: 8px 8px 32px; }
  figure { margin: 0 0 6px; }
  .slide { width: max-content; margin: 0 auto; box-shadow: 0 6px 24px rgba(27, 15, 49, 0.16); color: #000; user-select: text; text-align: left; line-height: 1.2; }
  figcaption { text-align: center; font-size: 12px; color: var(--muted); padding: 4px; }
</style>
