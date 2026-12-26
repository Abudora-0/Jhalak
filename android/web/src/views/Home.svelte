<script lang="ts" module>
  // Where each folder was scrolled to, so coming back from a file lands in the same place
  const places = new Map<string, number>();
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import { say } from '../lib/dialog.svelte';
  import { extOf, readableDate, readableSize } from '../lib/format';
  import Icon from '../lib/Icon.svelte';
  import { clearRecents, hasAccess, list, openPath, openRecent, pick, recents, requestAccess, roots, type Doc, type Entry, type Kind } from '../lib/native';

  let { folder = $bindable(), onopen }: { folder: string | null; onopen: (doc: Doc) => void } = $props();

  const storage = roots();
  const main = storage[0].path;
  const usual = [['Download', 'Downloads'], ['Documents', 'Documents'], ['DCIM', 'Camera'], ['Pictures', 'Pictures'], ['Movies', 'Movies']];

  let access = $state(hasAccess());
  let recent = $state.raw(recents());
  let entries = $state.raw<Entry[] | null>(null);
  let shortcuts = $state.raw<{ name: string; path: string }[]>([]);
  let box = $state<HTMLElement>();

  const title = $derived(folder === null ? 'Jhalak' : (storage.find((r) => r.path === folder)?.name ?? folder.slice(folder.lastIndexOf('/') + 1)));

  export function refresh() {
    access = hasAccess();
    recent = recents();
    entries = access && folder !== null ? list(folder) : null;
    const top = access ? (list(main) ?? []) : [];
    shortcuts = usual.flatMap(([dir, name]) => top.filter((e) => e.dir && e.name === dir).map((e) => ({ name, path: e.path })));
  }

  function go(to: string | null) {
    if (box) places.set(folder ?? '', box.scrollTop);
    folder = to;
    refresh();
    requestAnimationFrame(() => box && (box.scrollTop = places.get(folder ?? '') ?? 0));
  }

  /** One folder up. False at the top. */
  export function up(): boolean {
    if (folder === null) return false;
    places.delete(folder);
    go(storage.some((r) => r.path === folder) ? null : folder.slice(0, folder.lastIndexOf('/')));
    return true;
  }

  function show(opened: ReturnType<typeof openPath>) {
    if (!opened) return;
    if ('error' in opened) {
      say(opened.error, true);
      return refresh();
    }
    if (box) places.set(folder ?? '', box.scrollTop);
    onopen(opened);
  }

  const badge = (kind: Kind, name: string) => ({ kind, label: (extOf(name) || 'file').slice(0, 4) });

  onMount(() => {
    refresh();
    if (box) box.scrollTop = places.get(folder ?? '') ?? 0;
  });
</script>

<header>
  {#if folder === null}
    <img src="logo.svg" alt="" width="30" height="30" />
  {:else}
    <button class="icon-btn" aria-label="Up one folder" onclick={up}><Icon name="back" /></button>
  {/if}
  <h1 class={{ brand: folder === null }}>{title}</h1>
  <button class="icon-btn" aria-label="Open with the system picker" onclick={pick}><Icon name="open" /></button>
</header>

<main bind:this={box}>
  {#if folder === null}
    {#if !access}
      <section class="ask">
        <h2>Browse your files</h2>
        <p>To list folders here, Android has to allow Jhalak to see all files. Jhalak works offline, so nothing leaves the phone.</p>
        <button class="btn main" onclick={requestAccess}>Allow access</button>
        <button class="btn" onclick={pick}>Pick a single file</button>
      </section>
    {/if}

    {#if recent.length}
      <div class="head">
        <h2>Recent</h2>
        <button onclick={() => { clearRecents(); refresh(); }}>Clear</button>
      </div>
      {#each recent.slice(0, 8) as item (item.key)}
        {@render row(item.name, badge(item.kind, item.name), '', () => show(openRecent(item.key)))}
      {/each}
    {/if}

    {#if access}
      <div class="head"><h2>Folders</h2></div>
      {#each shortcuts as s (s.path)}
        {@render row(s.name, null, '', () => go(s.path))}
      {/each}
      {#each storage as r (r.path)}
        {@render row(r.name, null, '', () => go(r.path))}
      {/each}
    {/if}
  {:else if !access}
    <p class="empty">Access to files was turned off.</p>
  {:else if entries === null}
    <p class="empty">Android does not let apps read this folder.</p>
  {:else}
    {#each entries as e (e.path)}
      {#if e.dir}
        {@render row(e.name, null, readableDate(e.modified), () => go(e.path))}
      {:else}
        {@render row(e.name, badge(e.kind as Kind, e.name), `${readableSize(e.size)} · ${readableDate(e.modified)}`, () => show(openPath(e.path)))}
      {/if}
    {:else}
      <p class="empty">This folder is empty.</p>
    {/each}
  {/if}
</main>

{#snippet row(name: string, mark: { kind: Kind; label: string } | null, detail: string, open: () => void)}
  <button class="row" onclick={open}>
    {#if mark}
      <span class="mark" data-kind={mark.kind}>{mark.label}</span>
    {:else}
      <span class="mark folder"><Icon name="folder" /></span>
    {/if}
    <span class="text">
      <span class="name" dir="auto">{name}</span>
      {#if detail}<small>{detail}</small>{/if}
    </span>
    {#if !mark}<span class="more"><Icon name="chevron" size={16} /></span>{/if}
  </button>
{/snippet}

<style>
  header { flex: none; display: flex; align-items: center; gap: 10px; min-height: 60px; padding: 0 6px 0 16px; background: var(--titlebar); }
  header:has(.icon-btn + h1) { padding-left: 4px; }
  h1 { flex: 1; min-width: 0; margin: 0; font-size: 17px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  h1.brand { font: 24px/1.2 Gloock, serif; }
  main { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 8px 24px; }
  .head { display: flex; align-items: center; justify-content: space-between; margin: 18px 8px 4px; }
  .head h2 { margin: 0; font: 19px Gloock, serif; }
  .head button { border: 0; background: transparent; min-height: 44px; padding: 0 8px; font-size: 13px; color: var(--accent); }
  .ask { margin: 12px 4px 0; padding: 20px; border-radius: 20px; background: var(--panel); border: 1px solid var(--glass-line); display: flex; flex-direction: column; gap: 10px; }
  .ask h2 { margin: 0; font: 24px Gloock, serif; }
  .ask p { margin: 0 0 4px; font-size: 13.5px; color: var(--muted); }
  .row { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 60px; padding: 6px 8px; border: 0; border-radius: 14px; background: transparent; text-align: left; }
  .row:active { background: color-mix(in srgb, var(--text) 10%, transparent); }
  .text { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.35; }
  .name { overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; text-align: left; }
  small { font-size: 12px; color: var(--muted); }
  .more { color: var(--muted); }
  .empty { padding: 40px 16px; text-align: center; color: var(--muted); }
  .mark {
    width: 42px; height: 42px; flex: none; display: grid; place-items: center; border-radius: 12px;
    font-size: 10.5px; font-weight: 700; text-transform: uppercase; color: #fff; background: #5d5478;
  }
  .folder { background: var(--chip); color: var(--accent); }
  [data-kind='pdf'] { background: #b9346f; }
  [data-kind='word'], [data-kind='doc'] { background: #5b3fd1; }
  [data-kind='sheet'] { background: #157a60; }
  [data-kind='slides'], [data-kind='ppt'] { background: #b35a22; }
  [data-kind='image'] { background: #2f6fb8; }
  [data-kind='video'] { background: #b52c52; }
</style>
