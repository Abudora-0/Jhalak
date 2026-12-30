<script lang="ts">
  import { onMount } from 'svelte';
  import { textFinder } from '../lib/find';
  import { legacyText, type Slide } from '../lib/legacy';
  import { bytesOf, type Doc } from '../lib/native';
  import { pinch } from '../lib/pinch';
  import { remember, resume } from '../lib/place';
  import TopBar from '../lib/TopBar.svelte';

  let { doc, onback }: { doc: Doc; onback: () => void } = $props();

  let slides = $state.raw<Slide[] | null>(null);
  let failure = $state('');
  let zoom = $state(1);
  let content = $state<HTMLElement>();
  const finder = textFinder(() => content);

  onMount(() => {
    (async () => (slides = legacyText(await bytesOf(doc), doc.kind === 'ppt' ? 'ppt' : 'doc')))().catch(
      (e) => (failure = `This file could not be opened. ${e.message}`),
    );
  });
</script>

<TopBar name={doc.name} {onback} shared={doc.id} finder={slides ? finder : undefined} />
<div class="notice">{doc.kind === 'ppt' ? 'These slides could not be drawn, so only their text is shown.' : 'Old Office format: the text only, without layout or pictures.'}</div>
<div class="stage">
  {#if failure}
    <div class="waiting">{failure}</div>
  {:else if !slides}
    <div class="waiting">Opening…</div>
  {:else}
    <div class="scroller" {@attach remember(doc)} {@attach (box) => resume(doc, box)} {@attach pinch({ get: () => zoom, set: (z) => { zoom = z; }, min: 0.8, max: 3 })}>
      <div class="content" bind:this={content} style:zoom>
        {#each slides as slide, i (i)}
          <section>
            {#if doc.kind === 'ppt'}<h2>Slide {i + 1}</h2>{/if}
            {#each slide.lines as line, n (n)}<p dir="auto">{line}</p>{/each}
          </section>
        {:else}
          <p>No text was found.</p>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .content { max-width: 760px; margin: 0 auto; padding: 10px 10px 48px; user-select: text; }
  section { background: #fff; border: 1px solid var(--line); border-radius: 12px; padding: 18px; margin-bottom: 10px; overflow-wrap: anywhere; }
  h2 { margin: 0 0 10px; font: 18px Gloock, serif; color: var(--muted); }
  p { margin: 0 0 0.5em; white-space: pre-wrap; min-height: 1em; tab-size: 4; }
</style>
