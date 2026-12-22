<script lang="ts">
  import { extOf, fileUrl, nameOf, thumbUrl } from '../lib/file';

  let { paths, current, version, onpick }: { paths: string[]; current: string; version: number; onpick: (p: string) => void } = $props();

  const CELL = 102;
  let strip = $state<HTMLElement>();
  let width = $state(0);
  let left = $state(0);

  // Only the thumbnails in view exist, so a folder of thousands stays light
  const first = $derived(Math.max(0, Math.floor(left / CELL) - 3));
  const visible = $derived(paths.slice(first, first + Math.ceil(width / CELL) + 6));

  // Gliding there on opening would load every thumbnail on the way
  let settled = false;
  $effect(() => {
    const i = paths.indexOf(current);
    if (!strip || !width || i < 0) return;
    strip.scrollTo({ left: i * CELL - (width - CELL) / 2, behavior: settled ? 'smooth' : 'instant' });
    settled = true;
  });
</script>

<div class="strip" bind:this={strip} bind:clientWidth={width} onscroll={() => (left = strip!.scrollLeft)}
  onwheel={(e) => { strip!.scrollLeft += e.deltaY; }}>
  <div class="row" style:width="{paths.length * CELL}px">
    {#each visible as p, i (p)}
      <button style:left="{(first + i) * CELL + 5}px" aria-label={nameOf(p)} aria-current={p === current} title={nameOf(p)} tabindex={p === current ? 0 : -1} onclick={() => onpick(p)}>
        <img src={extOf(p) === 'svg' ? fileUrl(p) : `${thumbUrl(p)}?v=${version}`} alt="" onerror={(e) => ((e.currentTarget as HTMLElement).style.visibility = 'hidden')} />
      </button>
    {/each}
  </div>
</div>

<style>
  .strip { height: 96px; flex: none; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; display: flex; }
  .row { position: relative; height: 100%; margin: 0 auto; flex: none; }
  button { position: absolute; top: 16px; width: 98px; height: 64px; margin-left: -3px; padding: 0; border: 3px solid transparent; border-radius: 12px; background: var(--chip); overflow: hidden; }
  button:hover { border-color: var(--line-strong); }
  button[aria-current='true'] { border-color: var(--accent); }
  img { width: 100%; height: 100%; object-fit: cover; display: block; border-radius: 8px; }
  @media (max-height: 520px) { .strip { display: none; } }
</style>
