<script lang="ts" module>
  // Kept while a file is open, so coming back lands in the same place
  const places = new Map<string, number>();
  const before: (string | null)[] = [];
  let lastQuery: string | null = null;
  const lengths = new Map<string, number>(); // how far each long list was filled in
  const BATCH = 90;
</script>

<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { say } from '../lib/dialog.svelte';
  import { extOf, readableDate, readableSize } from '../lib/format';
  import Icon from '../lib/Icon.svelte';
  import type { IconName } from '../lib/icons';
  import { nearEnd, thumb } from '../lib/lazy';
  import Menu from '../lib/Menu.svelte';
  import Notices from '../lib/Notices.svelte';
  import { clearRecents, hasAccess, list, openPath, openRecent, pick, recents, remove, requestAccess, roots, search, library, thumbUrl, type Doc, type Entry, type Kind, type Recent, type Shelf } from '../lib/native';
  import { progressOf } from '../lib/place';
  import { asGrid, pins, setGrid, setSortOrder, sortOrder, togglePin, type Sort } from '../lib/prefs';

  let { folder = $bindable(), onopen }: { folder: string | null; onopen: (doc: Doc) => void } = $props();

  const storage = roots();
  const main = storage[0].path;
  const usual = [['Download', 'Downloads'], ['Documents', 'Documents'], ['DCIM', 'Camera'], ['Pictures', 'Pictures'], ['Movies', 'Movies']];
  const sorts: [Sort, string][] = [['newest', 'Newest first'], ['name', 'Name'], ['size', 'Largest first']];

  const shelves: [Shelf, string, IconName, Kind][] = [
    ['comics', 'Comics', 'book', 'comic'],
    ['documents', 'Documents', 'file', 'word'],
    ['pictures', 'Pictures', 'image', 'image'],
    ['videos', 'Videos', 'play', 'video'],
  ];

  let access = $state(hasAccess());
  let recent = $state.raw(recents());
  // Undefined while Android is still looking, null for a folder that cannot be read
  let entries = $state.raw<Entry[] | null | undefined>();
  let shortcuts = $state.raw<{ name: string; path: string }[]>([]);
  let pinned = $state.raw(pins());
  let query = $state(lastQuery); // null while not searching
  let found = $state.raw<Entry[] | null>(null);
  let lost = $state(0); // counts deletions, so a search is run again
  let sort = $state(sortOrder());
  let grid = $state(asGrid());
  let menu = $state(false);
  let notices = $state(false);
  let box = $state<HTMLElement>();
  let length = $state(lengths.get(folder ?? '') ?? BATCH);

  // A library shelf is browsed like a folder, under the name "library:<shelf>"
  const shelfOf = (to: string | null) => shelves.find(([id]) => to === `library:${id}`);
  const shelf = $derived(shelfOf(folder));
  const isRoot = $derived(storage.some((r) => r.path === folder));
  const title = $derived(folder === null ? 'Jhalak' : (shelf?.[1] ?? storage.find((r) => r.path === folder)?.name ?? folder.slice(folder.lastIndexOf('/') + 1)));
  const isPinned = $derived(pinned.some((p) => p.path === folder));

  const isMedia = (e: Entry) => e.kind === 'image' || e.kind === 'video';
  const folders = $derived(entries?.filter((e) => e.dir) ?? []);
  const files = $derived.by(() => {
    const all = entries?.filter((e) => !e.dir) ?? [];
    return all.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true });
      return sort === 'size' ? b.size - a.size : b.modified - a.modified;
    });
  });
  const media = $derived(grid ? files.filter(isMedia) : []);
  const comics = $derived(grid ? files.filter((e) => e.kind === 'comic') : []);
  const others = $derived(grid ? files.filter((e) => !isMedia(e) && e.kind !== 'comic') : files);
  // A folder of nothing but pictures may well be a chapter
  const readable = $derived(!shelf && !folders.length && files.length > 1 && files.every((e) => e.kind === 'image'));

  const longest = $derived(Math.max(media.length, comics.length, others.length));

  function fill() {
    length += BATCH;
    lengths.set(folder ?? '', length);
  }

  const resumable = $derived(recent.find((r) => { const p = progressOf(r.key); return p > 0 && p < 0.98; }));

  // Answers come in later: one for a folder that has since been left is dropped
  let asked = 0;
  let listed: string | null = null;

  export async function refresh() {
    access = hasAccess();
    recent = recents();
    pinned = pins();
    lost++;
    const mine = ++asked;
    const at = folder;
    if (at !== listed) entries = undefined;
    listed = at;
    if (!access) return;
    if (at === null) {
      const top = (await list(main).catch(() => null)) ?? [];
      if (mine !== asked) return;
      shortcuts = usual.flatMap(([dir, name]) => top.filter((e) => e.dir && e.name === dir).map((e) => ({ name, path: e.path })));
      return;
    }
    const open = shelfOf(at);
    const got = await (open ? library(open[0]) : list(at)).catch(() => null);
    if (mine === asked) entries = got;
  }

  $effect(() => {
    lost;
    lastQuery = query;
    const text = query?.trim();
    const within = folder ?? '';
    if (!text) {
      found = null;
      return;
    }
    // A shelf is already all here
    if (shelfOf(folder)) {
      found = searchShelf(entries ?? [], text.toLowerCase());
      return;
    }
    let stale = false;
    const wait = setTimeout(async () => {
      const got = await search(text, within).catch(() => []);
      if (!stale) found = got;
    }, 200);
    return () => {
      stale = true;
      clearTimeout(wait);
    };
  });

  /** The shelf's files by name, after any folder of theirs with such a name. */
  function searchShelf(all: Entry[], text: string): Entry[] {
    const has = (name: string) => name.toLowerCase().includes(text);
    const parents = new Set(all.map((e) => e.path.slice(0, e.path.lastIndexOf('/'))));
    const dirs = [...parents]
      .filter((path) => !storage.some((r) => r.path === path))
      .map((path): Entry => ({ name: path.slice(path.lastIndexOf('/') + 1), path, dir: true, size: 0, modified: 0, kind: 'folder' }))
      .filter((e) => has(e.name));
    return [...dirs, ...all.filter((e) => has(e.name)).slice(0, 200)];
  }

  /** Scrolls to where the folder was left, once its files are on the screen. */
  async function place() {
    await tick();
    if (box) box.scrollTop = places.get(folder ?? '') ?? 0;
  }

  async function show(to: string | null) {
    folder = to;
    length = lengths.get(to ?? '') ?? BATCH;
    await refresh();
    place();
  }

  function go(to: string) {
    if (box) places.set(folder ?? '', box.scrollTop);
    before.push(folder);
    places.delete(to);
    lengths.delete(to);
    query = null;
    show(to);
  }

  /** Back to where the user came from. False on the first screen. */
  export function up(): boolean {
    if (query !== null) {
      query = null;
      return true;
    }
    if (folder === null) return false;
    show(before.pop() ?? null);
    return true;
  }

  function open(opened: ReturnType<typeof openPath>) {
    if (!opened) return;
    if ('error' in opened) {
      say(opened.error, true);
      return refresh();
    }
    if (box) places.set(folder ?? '', box.scrollTop);
    onopen(opened);
  }

  const openEntry = (e: Entry) => (e.dir ? go(e.path) : open(openPath(e.path)));

  function pin(path: string) {
    say(togglePin(path) ? 'Pinned to the first screen' : 'Unpinned');
    pinned = pins();
  }

  /** The folder a path is in, as shown to the user. */
  function where(path: string) {
    const parent = path.slice(0, path.lastIndexOf('/'));
    const root = storage.find((r) => path.startsWith(`${r.path}/`));
    if (!root) return parent;
    return parent === root.path ? root.name : parent.slice(root.path.length + 1);
  }

  interface Mark { kind: Kind; label: string; thumb?: string }
  const mark = (kind: Kind, name: string, path?: string, modified?: number): Mark => ({
    kind,
    label: (extOf(name) || 'file').slice(0, 4),
    thumb: path && (kind === 'image' || kind === 'video' || kind === 'comic') ? thumbUrl(path, modified) : undefined,
  });
  const entryMark = (e: Entry) => mark(e.kind as Kind, e.name, e.path, e.modified);

  const recentMark = (item: Recent) => mark(item.kind, item.name, item.key.startsWith('/') ? item.key : undefined);

  function read(key: string) {
    const part = progressOf(key);
    if (!part) return '';
    return part >= 0.98 ? 'Read' : `${Math.max(1, Math.round(part * 100))}% read`;
  }

  const coverName = (name: string) => name.replace(/\.(cbz|cbr)$/i, '');

  const drop = (event: Event) => (event.currentTarget as HTMLElement).remove();

  onMount(() => {
    refresh().then(place);
  });
</script>

<header>
  {#if query !== null}
    <button class="icon-btn" aria-label="Close search" onclick={up}><Icon name="back" /></button>
    <input type="text" inputmode="search" enterkeyhint="search" autocomplete="off" aria-label="Search by name" placeholder={folder === null ? 'Search files and folders' : shelf ? `Search ${title.toLowerCase()}` : 'Search this folder'} bind:value={query} {@attach (input) => input.focus()} />
  {:else}
    {#if folder === null}
      <img src="logo.svg" alt="" width="30" height="30" />
    {:else}
      <button class="icon-btn" aria-label="Back" onclick={up}><Icon name="back" /></button>
    {/if}
    <h1 class={{ brand: folder === null }}>{title}</h1>
    {#if access}
      <button class="icon-btn" aria-label="Search" onclick={() => (query = '')}><Icon name="search" /></button>
    {/if}
    {#if folder === null}
      <button class="icon-btn" aria-label="Open with the system picker" onclick={pick}><Icon name="open" /></button>
    {:else if access}
      {#if !isRoot && !shelf}
        <button class={['icon-btn', { on: isPinned }]} aria-label={isPinned ? 'Unpin this folder' : 'Pin this folder'} aria-pressed={isPinned} onclick={() => pin(folder!)}><Icon name="pin" /></button>
      {/if}
      <button class="icon-btn" aria-label="Sort and view" onclick={() => (menu = true)}><Icon name="more" /></button>
    {/if}
  {/if}
</header>

<main bind:this={box}>
  {#if query !== null}
    {#each found ?? [] as e (e.path)}
      {@render row(e.name, e.dir ? null : entryMark(e), where(e.path), () => openEntry(e), e.dir ? undefined : () => remove(e.path))}
    {:else}
      <p class="empty">{found ? 'Nothing has that in its name.' : 'Type part of a file or folder name.'}</p>
    {/each}
  {:else if folder === null}
    {#if !access}
      <section class="ask">
        <h2>Browse your files</h2>
        <p>To list folders here, Android has to allow Jhalak to see all files. Jhalak works offline, so nothing leaves the phone.</p>
        <button class="btn main" onclick={requestAccess}>Allow access</button>
        <button class="btn" onclick={pick}>Pick a single file</button>
      </section>
    {/if}

    {#if resumable}
      {const part = $derived(progressOf(resumable.key))}
      {const face = $derived(recentMark(resumable))}
      <button class="resume" onclick={() => open(openRecent(resumable.key))}>
        <span class="mark" data-kind={face.kind}>
          {face.label}
          {#if face.thumb}<img src={face.thumb} alt="" onerror={drop} />{/if}
        </span>
        <span class="text">
          <small>Continue reading</small>
          <span class="name" dir="auto">{resumable.name}</span>
          <span class="bar"><span style:width="{part * 100}%"></span></span>
          <small>{read(resumable.key)}</small>
        </span>
      </button>
    {/if}

    {#if access && pinned.length}
      <div class="head"><h2>Pinned</h2></div>
      {#each pinned as p (p.path)}
        {@render row(p.name, null, where(p.path), () => go(p.path), () => pin(p.path))}
      {/each}
    {/if}

    {#if access}
      <div class="head"><h2>Library</h2></div>
      <div class="shelves">
        {#each shelves as [id, label, icon, kind] (id)}
          <button onclick={() => go(`library:${id}`)}>
            <span class="mark" data-kind={kind}><Icon name={icon} /></span>
            {label}
          </button>
        {/each}
      </div>
    {/if}

    {#if recent.length}
      <div class="head">
        <h2>Recent</h2>
        <button onclick={() => { clearRecents(); refresh(); }}>Clear</button>
      </div>
      {#each recent.slice(0, 6) as item (item.key)}
        {@render row(item.name, recentMark(item), read(item.key), () => open(openRecent(item.key)))}
      {/each}
    {/if}

    {#if access}
      <div class="head"><h2>Folders</h2></div>
      {#each shortcuts as s (s.path)}
        {@render row(s.name, null, '', () => go(s.path), () => pin(s.path))}
      {/each}
      {#each storage as r (r.path)}
        {@render row(r.name, null, '', () => go(r.path))}
      {/each}
    {/if}

    <button class="about" onclick={() => (notices = true)}>Open source licences</button>
  {:else if !access}
    <p class="empty">Access to files was turned off.</p>
  {:else if entries === undefined}
    <p class="empty">Looking…</p>
  {:else if entries === null}
    <p class="empty">This folder cannot be read.</p>
  {:else}
    {#each folders as e (e.path)}
      {@render row(e.name, null, readableDate(e.modified), () => go(e.path), () => pin(e.path))}
    {/each}
    {#if readable}
      <button class="btn as-comic" onclick={() => open(openPath(folder!))}><Icon name="book" size={18} /> Read these pictures as a comic</button>
    {/if}
    {#each others.slice(0, length) as e (e.path)}
      {@render row(e.name, entryMark(e), [shelf ? where(e.path) : readableSize(e.size), readableDate(e.modified), read(e.path)].filter(Boolean).join(' · '), () => open(openPath(e.path)), () => remove(e.path))}
    {/each}
    {#if comics.length}
      {#if folders.length || others.length}
        <div class="head"><h2>Comics</h2></div>
      {/if}
      <div class="grid covers">
        {#each comics.slice(0, length) as e (e.path)}
          {const part = $derived(progressOf(e.path))}
          <button class="cover" onclick={() => open(openPath(e.path))} oncontextmenu={(held) => { held.preventDefault(); remove(e.path); }}>
            <span class="tile">
              <span class="mark" data-kind="comic">{extOf(e.name)}</span>
              <img alt="" onerror={drop} {@attach thumb(thumbUrl(e.path, e.modified))} />
              {#if part}<span class="bar"><span style:width="{part * 100}%"></span></span>{/if}
            </span>
            <span class="name" dir="auto">{coverName(e.name)}</span>
          </button>
        {/each}
      </div>
    {/if}
    {#if media.length}
      {#if folders.length || others.length || comics.length}
        <div class="head"><h2>Pictures and videos</h2></div>
      {/if}
      <div class="grid">
        {#each media.slice(0, length) as e (e.path)}
          <button class="tile" aria-label={e.name} onclick={() => open(openPath(e.path))} oncontextmenu={(held) => { held.preventDefault(); remove(e.path); }}>
            <span class="mark" data-kind={e.kind}>{extOf(e.name)}</span>
            <img alt="" onerror={drop} {@attach thumb(thumbUrl(e.path, e.modified))} />
            {#if e.kind === 'video'}<span class="play"></span>{/if}
          </button>
        {/each}
      </div>
    {/if}
    {#if longest > length}
      {#key length}<div class="end" {@attach nearEnd(fill)}></div>{/key}
    {/if}
    {#if !entries.length}
      <p class="empty">{shelf ? `No ${title.toLowerCase()} on this phone yet.` : 'This folder is empty.'}</p>
    {/if}
  {/if}
</main>

{#if menu}
  <Menu onclose={() => (menu = false)}>
    <p>Sort files by</p>
    {#each sorts as [value, label] (value)}
      <button role="radio" aria-checked={sort === value} onclick={() => { sort = value; setSortOrder(value); menu = false; }}>{label}</button>
    {/each}
    <p>Pictures, videos and comics as</p>
    {#each [[true, 'Grid'], [false, 'List']] as const as [value, label] (label)}
      <button role="radio" aria-checked={grid === value} onclick={() => { grid = value; setGrid(value); menu = false; }}>{label}</button>
    {/each}
  </Menu>
{/if}

{#if notices}
  <Notices onclose={() => (notices = false)} />
{/if}

{#snippet row(name: string, mark: Mark | null, detail: string, act: () => void, hold?: () => void)}
  <button class="row" onclick={act} oncontextmenu={(e) => { e.preventDefault(); hold?.(); }}>
    {#if mark}
      <span class="mark" data-kind={mark.kind}>
        {mark.label}
        {#if mark.thumb}<img alt="" onerror={drop} {@attach thumb(mark.thumb)} />{/if}
      </span>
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
  header { flex: none; display: flex; align-items: center; gap: 4px; min-height: 60px; padding: 0 6px 0 16px; background: var(--titlebar); }
  header:has(> .icon-btn:first-child) { padding-left: 4px; }
  header input { flex: 1; min-width: 0; }
  h1 { flex: 1; min-width: 0; margin: 0 0 0 6px; font-size: 17px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  h1.brand { font: 25px/1.3 Righteous, sans-serif; }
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
  small { font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
  .more { color: var(--muted); }
  .end { height: 1px; }
  .about { display: block; min-height: 44px; margin: 20px auto 0; padding: 0 12px; border: 0; background: transparent; font-size: 12px; color: var(--muted); }
  .empty { padding: 40px 16px; text-align: center; color: var(--muted); }

  .mark {
    position: relative; overflow: hidden; width: 42px; height: 42px; flex: none; display: grid; place-items: center; border-radius: 12px;
    font-size: 10.5px; font-weight: 700; text-transform: uppercase; color: #fff; background: #5d5478;
  }
  .mark img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .folder { background: var(--chip); color: var(--accent); }
  [data-kind='comic'] { background: #8a3fb8; }

  .resume { display: flex; align-items: center; gap: 14px; width: calc(100% - 8px); margin: 8px 4px 0; padding: 12px; border: 1px solid var(--glass-line); border-radius: 18px; background: var(--panel); text-align: left; }
  .resume .mark { width: 62px; height: 84px; }
  .resume small:first-child { color: var(--accent); }
  .bar { display: block; height: 3px; margin: 6px 0 4px; border-radius: 2px; overflow: hidden; background: rgba(255, 255, 255, 0.16); }
  .bar span { display: block; height: 100%; background: var(--accent); }
  .shelves { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 0 4px; }
  .shelves button { display: flex; align-items: center; gap: 10px; min-height: 58px; padding: 8px; border: 1px solid var(--glass-line); border-radius: 16px; background: var(--panel); text-align: left; }
  .shelves button:active, .resume:active, .cover:active { opacity: 0.7; }
  .shelves .mark { width: 38px; height: 38px; }
  .as-comic { display: flex; align-items: center; justify-content: center; gap: 8px; width: calc(100% - 8px); margin: 6px 4px; }
  [data-kind='pdf'] { background: #b9346f; }
  [data-kind='word'], [data-kind='doc'] { background: #5b3fd1; }
  [data-kind='sheet'] { background: #157a60; }
  [data-kind='slides'], [data-kind='ppt'] { background: #b35a22; }
  [data-kind='image'] { background: #2f6fb8; }
  [data-kind='video'] { background: #b52c52; }

  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 3px; margin-top: 6px; }
  .tile { position: relative; aspect-ratio: 1; padding: 0; border: 0; border-radius: 8px; overflow: hidden; background: var(--chip); }
  .tile:active { opacity: 0.7; }
  .tile .mark { position: absolute; left: 50%; top: 50%; translate: -50% -50%; }
  .tile img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .covers { gap: 12px 8px; }
  .cover { min-width: 0; padding: 0; border: 0; background: transparent; text-align: left; }
  .cover .tile { display: block; aspect-ratio: 2 / 3; }
  .cover .tile img { object-position: top; }
  .cover .name { margin-top: 4px; font-size: 12.5px; line-height: 1.3; }
  .cover .bar { position: absolute; inset: auto 6px 6px; margin: 0; background: rgba(0, 0, 0, 0.6); }
  .play { position: absolute; left: 6px; bottom: 6px; width: 24px; height: 24px; border-radius: 50%; background: rgba(18, 10, 36, 0.72); }
  .play::after { content: ''; position: absolute; left: 9px; top: 7px; border-style: solid; border-width: 5px 0 5px 8px; border-color: transparent transparent transparent #fff; }
</style>
