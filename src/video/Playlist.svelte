<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { nameOf, thumbUrl } from '../lib/file';
  import { clock } from './format';

  let { paths, current, seconds, onpick }: { paths: string[]; current: string; seconds: number; onpick: (p: string) => void } = $props();

  const ROW = 76;
  let list = $state<HTMLElement>();
  let height = $state(0);
  let top = $state(0);
  let lengths = $state<Record<string, number | null>>({});

  const first = $derived(Math.max(0, Math.floor(top / ROW) - 1));
  const visible = $derived(paths.slice(first, first + Math.ceil(height / ROW) + 3));

  $effect(() => {
    for (const p of visible) {
      if (p in lengths) continue;
      lengths[p] = null;
      invoke<number | null>('media_seconds', { path: p }).then((s) => (lengths[p] = s), () => {});
    }
  });
  $effect(() => { if (list) list.scrollTop = Math.max(0, paths.indexOf(current) * ROW - ROW); });
</script>

<aside class="glass">
  <h2>Up next in this folder</h2>
  <div class="list" style:height="{Math.min(4, paths.length) * ROW}px" bind:this={list} bind:clientHeight={height} onscroll={(e) => (top = e.currentTarget.scrollTop)}>
    <div style:height="{paths.length * ROW}px">
      {#each visible as p, i (p)}
        {@render row(p, first + i)}
      {/each}
    </div>
  </div>
</aside>

{#snippet row(p: string, i: number)}
  <button style:top="{i * ROW}px" aria-current={p === current} title={nameOf(p)} onclick={() => onpick(p)}>
    <span class="pic"><img src={thumbUrl(p)} alt="" onerror={(e) => ((e.currentTarget as HTMLElement).style.visibility = 'hidden')} /></span>
    <span class="text"><b>{nameOf(p)}</b><small>{p === current && seconds ? clock(seconds) : lengths[p] ? clock(lengths[p]!) : ''}</small></span>
  </button>
{/snippet}

<style>
  aside { position: absolute; right: 20px; top: 64px; width: 320px; max-width: calc(100% - 40px); max-height: calc(100% - 64px - 150px); display: flex; flex-direction: column; padding: 14px; border-radius: 20px; }
  h2 { margin: 0; padding: 4px 8px 8px; font-size: 14px; font-weight: 600; }
  .list { overflow-y: auto; min-height: 0; flex: 0 1 auto; }
  .list > div { position: relative; }
  button { position: absolute; left: 0; right: 0; height: 70px; display: flex; align-items: center; gap: 12px; padding: 8px; border: 0; border-radius: 12px; background: transparent; text-align: left; }
  button:hover { background: rgba(255, 255, 255, 0.08); }
  button[aria-current='true'] { background: rgba(124, 240, 196, 0.18); }
  .pic { width: 96px; height: 54px; flex: none; border-radius: 8px; overflow: hidden; background: var(--chip); }
  img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .text { min-width: 0; font-size: 13px; }
  b { display: block; font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { font-size: 13px; opacity: 0.75; }
</style>
