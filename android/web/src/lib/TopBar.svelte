<script lang="ts">
  import { onDestroy, type Snippet } from 'svelte';
  import type { Finder } from './find';
  import Icon from './Icon.svelte';
  import Menu from './Menu.svelte';
  import { removable, remove, share } from './native';

  interface Props {
    name: string;
    detail?: string;
    onback: () => void;
    /** Id of the open file, for Share and Delete. */
    shared?: string;
    finder?: Finder;
    children?: Snippet;
  }
  let { name, detail = '', onback, shared, finder, children }: Props = $props();

  const path = $derived(shared ? removable(shared) : '');

  let menu = $state(false);
  let searching = $state(false);
  let query = $state('');
  let total = $state(0);
  let at = $state(0);
  let wait = 0;
  let latest = 0;

  function type() {
    clearTimeout(wait);
    wait = window.setTimeout(look, 250);
  }

  async function look() {
    clearTimeout(wait);
    const mine = ++latest;
    const count = query.trim() ? await finder!.find(query.trim()) : (finder!.clear(), 0);
    if (mine !== latest) return; // more was typed meanwhile
    total = count;
    at = 0;
    if (count) finder!.show(0);
  }

  function step(by: number) {
    if (!total) return;
    at = (at + by + total) % total;
    finder!.show(at);
  }

  function close() {
    clearTimeout(wait);
    latest++;
    searching = false;
    query = '';
    total = 0;
    finder?.clear();
  }

  // The source view of a Markdown file has its own search
  $effect(() => {
    if (!finder && searching) close();
  });
  onDestroy(() => {
    if (searching) close();
  });

  // The Android back button sends "cancel" to whatever can be closed
  const closable = (element: Element) => {
    element.addEventListener('cancel', close);
    return () => element.removeEventListener('cancel', close);
  };
</script>

{#if searching}
  <header data-closable {@attach closable}>
    <button class="icon-btn" aria-label="Close search" onclick={close}><Icon name="back" /></button>
    <form onsubmit={(e) => { e.preventDefault(); if (total) step(1); else look(); }}>
      <input type="text" inputmode="search" enterkeyhint="search" autocomplete="off" aria-label="Find in this file" placeholder="Find in this file" bind:value={query} oninput={type} {@attach (input) => input.focus()} />
    </form>
    <span class="count" role="status">{total ? `${at + 1}/${total}` : query.trim() ? '0' : ''}</span>
    <button class="icon-btn" aria-label="Previous match" disabled={!total} onclick={() => step(-1)}><Icon name="up" /></button>
    <button class="icon-btn" aria-label="Next match" disabled={!total} onclick={() => step(1)}><Icon name="down" /></button>
  </header>
{:else}
  <header>
    <button class="icon-btn" aria-label="Back" onclick={onback}><Icon name="back" /></button>
    <div class="title">
      <span class="name" dir="auto">{name}</span>
      {#if detail}<span class="detail">{detail}</span>{/if}
    </div>
    {#if finder}
      <button class="icon-btn" aria-label="Find" onclick={() => (searching = true)}><Icon name="search" /></button>
    {/if}
    {@render children?.()}
    {#if path}
      <button class="icon-btn" aria-label="Share or delete" onclick={() => (menu = true)}><Icon name="more" /></button>
    {:else if shared}
      <button class="icon-btn" aria-label="Share" onclick={() => share(shared!)}><Icon name="share" /></button>
    {/if}
  </header>
{/if}

{#if menu}
  <Menu onclose={() => (menu = false)}>
    <button onclick={() => { menu = false; share(shared!); }}>Share <Icon name="share" size={18} /></button>
    <button onclick={() => { menu = false; remove(path); }}>Delete <Icon name="trash" size={18} /></button>
  </Menu>
{/if}

<style>
  header { flex: none; display: flex; align-items: center; min-height: 56px; padding: 0 4px; background: var(--titlebar); border-bottom: 1px solid var(--line); }
  .title { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; margin-inline: 4px; }
  .name { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
  .detail { font-size: 12px; color: var(--muted); white-space: nowrap; }
  form { flex: 1; min-width: 0; }
  .count { min-width: 3em; text-align: center; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--muted); }
</style>
