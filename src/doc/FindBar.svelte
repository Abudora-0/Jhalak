<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Icon from '../lib/Icon.svelte';

  let { within, onclose }: { within: HTMLElement; onclose: () => void } = $props();
  const MOST = 2000;
  let box: HTMLInputElement;
  let query = $state('');
  let at = $state(0);
  let found = $state.raw<Range[]>([]);

  /** Matches may run across elements, as coloured code splits words apart. */
  function matches(text: string): Range[] {
    const nodes: { node: Node; start: number }[] = [];
    let all = '';
    const walker = document.createTreeWalker(within, NodeFilter.SHOW_TEXT, (n) => (n.parentElement?.closest('style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
    while (walker.nextNode()) {
      nodes.push({ node: walker.currentNode, start: all.length });
      all += walker.currentNode.textContent;
    }
    const wanted = text.toLowerCase();
    const haystack = all.toLowerCase();
    const out: Range[] = [];
    let n = 0;
    for (let i = haystack.indexOf(wanted); i >= 0 && out.length < MOST; i = haystack.indexOf(wanted, i + wanted.length)) {
      const range = new Range();
      while (n + 1 < nodes.length && nodes[n + 1].start <= i) n++;
      range.setStart(nodes[n].node, i - nodes[n].start);
      let end = n;
      while (end + 1 < nodes.length && nodes[end + 1].start < i + wanted.length) end++;
      range.setEnd(nodes[end].node, i + wanted.length - nodes[end].start);
      out.push(range);
    }
    return out;
  }

  function show(index: number) {
    if (!found.length) return CSS.highlights.delete('find-now');
    at = (index + found.length) % found.length;
    const range = found[at];
    CSS.highlights.set('find-now', new Highlight(range));
    range.startContainer.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }

  async function search() {
    await tick();
    found = query ? matches(query) : [];
    CSS.highlights.set('find', new Highlight(...found));
    at = 0;
    show(0);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') { e.preventDefault(); show(at + (e.shiftKey ? -1 : 1)); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onclose(); }
  }

  export function focus() {
    box.focus();
    box.select();
  }

  onMount(() => {
    focus();
    return () => { CSS.highlights.delete('find'); CSS.highlights.delete('find-now'); };
  });
</script>

<div class="find" role="search">
  <input bind:this={box} bind:value={query} oninput={search} {onkeydown} placeholder="Find" aria-label="Find in this file" autocomplete="off" spellcheck="false" />
  <span aria-live="polite">{query ? (found.length ? `${at + 1} of ${found.length}` : 'Not found') : ''}</span>
  <button class="icon-btn" aria-label="Previous match" title="Previous (Shift+Enter)" disabled={!found.length} onclick={() => show(at - 1)}><Icon name="up" size={16} /></button>
  <button class="icon-btn" aria-label="Next match" title="Next (Enter)" disabled={!found.length} onclick={() => show(at + 1)}><Icon name="down" size={16} /></button>
  <button class="icon-btn" aria-label="Close search" title="Close (Esc)" onclick={onclose}><Icon name="close" size={16} /></button>
</div>

<style>
  .find {
    position: absolute; top: 10px; right: 24px; z-index: 4; display: flex; align-items: center; gap: 4px; padding: 6px 6px 6px 12px;
    border: 1px solid var(--line); border-radius: 16px; background: var(--panel); box-shadow: 0 12px 30px rgba(0, 0, 0, 0.3);
  }
  input { width: 200px; height: 36px; padding: 0 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); color: inherit; font: inherit; }
  span { min-width: 72px; font-size: 12px; opacity: 0.75; text-align: center; font-variant-numeric: tabular-nums; }
  .icon-btn { width: 36px; height: 36px; }
  :global(::highlight(find)) { background: rgba(255, 196, 0, 0.35); }
  :global(::highlight(find-now)) { background: #ff8a00; color: #1b0f31; }
</style>
