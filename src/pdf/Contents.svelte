<script lang="ts">
  import { untrack } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import { entryAt, openEntries, type Entry } from './outline';

  let { entries, starts, current, onpick }: {
    entries: Entry[];
    starts: (number | undefined)[]; // the page each entry points to, once known
    current: number; onpick: (entry: Entry) => void;
  } = $props();

  let list = $state<HTMLElement>();
  let closed = $state.raw<ReadonlySet<number>>(new Set(untrack(() => entries.flatMap((e, i) => (e.closed ? [i] : [])))));
  const shown = $derived(openEntries(entries, closed));
  const here = $derived.by(() => {
    // A closed parent stands in for the entry inside it
    let i = entryAt(starts, current);
    while (i >= 0 && !shown.includes(i)) i = entries[i].parent;
    return i;
  });

  $effect(() => { if (here >= 0) list?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' }); });

  function fold(i: number) {
    const next = new Set(closed);
    if (!next.delete(i)) next.add(i);
    closed = next;
  }
</script>

<div class="list" bind:this={list}>
  {#each shown as i (i)}
    {const e = $derived(entries[i])}
    <div class="entry" style:padding-left="{8 + Math.min(e.depth, 5) * 14}px">
      {#if e.children}
        <button class={['fold', { shut: closed.has(i) }]} aria-label={closed.has(i) ? `Open ${e.title}` : `Close ${e.title}`} aria-expanded={!closed.has(i)} onclick={() => fold(i)}><Icon name="down" size={14} /></button>
      {:else}<i></i>{/if}
      <button class="go" aria-current={i === here} disabled={!e.dest && !e.url} title={e.title} onclick={() => onpick(e)}>
        <span>{e.title}</span>{#if starts[i] !== undefined && starts[i]! >= 0}<small>{starts[i]! + 1}</small>{/if}
      </button>
    </div>
  {/each}
</div>

<style>
  .list { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 8px 16px 0; }
  .entry { display: flex; align-items: flex-start; }
  .fold, i { width: 22px; height: 32px; flex: none; }
  .fold { padding: 0; display: grid; place-items: center; border: 0; border-radius: 8px; background: transparent; }
  .fold.shut :global(svg) { transform: rotate(-90deg); }
  .go { flex: 1; min-width: 0; min-height: 32px; display: flex; align-items: baseline; gap: 8px; padding: 6px 8px; border: 0; border-radius: 9px; background: transparent; font-size: 12.5px; line-height: 1.5; text-align: left; }
  .go span { flex: 1; min-width: 0; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow-wrap: anywhere; }
  .go small { font-size: 11px; opacity: 0.6; font-variant-numeric: tabular-nums; }
  .fold:hover, .go:hover:not(:disabled, [aria-current='true']) { background: rgba(27, 15, 49, 0.07); }
  .go[aria-current='true'] { background: #fff; color: var(--accent); font-weight: 500; }
</style>
