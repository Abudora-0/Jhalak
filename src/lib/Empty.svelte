<script lang="ts">
  import { onMount } from 'svelte';
  import { clock } from '../video/format';
  import Dialog from './Dialog.svelte';
  import { extOf, fileExists, nameOf, pickFiles, pickFolder, thumbUrl, type Kind } from './file';
  import Icon from './Icon.svelte';
  import type { IconName } from './icons';
  import { entries, forget, forgetAll, type Entry } from './library';
  import Preview from './Preview.svelte';
  import TitleBar from './TitleBar.svelte';

  let { onopen }: { onopen: (paths: string[]) => void } = $props();

  const kinds: Record<Kind, [title: string, icon: IconName]> = {
    comic: ['Comics and manga', 'book'],
    video: ['Videos', 'play'],
    pdf: ['PDFs', 'onePage'],
    image: ['Photos', 'picture'],
    document: ['Documents', 'file'],
  };

  let recent = $state.raw<[string, Entry][]>([]);
  let ready = $state(false);
  let dialog: Dialog;

  // Newest first, so the section used last comes first too
  const sections = $derived([...new Set(recent.map(([, e]) => e.kind))].map((kind) => [kind, recent.filter(([, e]) => e.kind === kind).slice(0, 24)] as const));

  async function refresh() {
    const all = entries();
    // A file on a drive that is not plugged in stays in the list, it is only not shown
    const there = await Promise.all(all.map(([path]) => fileExists(path)));
    recent = all.filter((_, i) => there[i]);
    ready = true;
  }

  function progress({ kind, at, of, opened }: Entry): string {
    if (at !== undefined && of) {
      if (kind === 'video') return at >= of - 1 ? 'Watched' : `${clock(at)} of ${clock(of)}`;
      return `Page ${at} of ${of}`;
    }
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(opened).setHours(0, 0, 0, 0)) / 86_400_000);
    return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : new Date(opened).toLocaleDateString();
  }

  function remove(path: string) {
    forget(path);
    refresh();
  }

  async function clear() {
    const sure = await dialog.open({
      title: 'Clear the library?',
      body: 'Only the list is emptied. Your files stay where they are.',
      choices: [{ label: 'Clear', value: 'clear', look: 'danger' }],
    });
    if (sure !== 'clear') return;
    forgetAll();
    refresh();
  }

  onMount(() => { refresh(); });
</script>

<svelte:window onfocus={refresh} />

<TitleBar name="Jhalak" />
{#if ready && !recent.length}
  <main class="welcome">
    <img src="/logo.svg" alt="" width="96" height="96" />
    <h1>Jhalak</h1>
    <p>Drop a video, photo, PDF, comic or document here.</p>
    <div class="buttons">
      <button class="main" onclick={async () => onopen(await pickFiles())}>Open a file</button>
      <button onclick={async () => onopen(await pickFolder())}>Open a comic folder</button>
    </div>
    <small>Ctrl+O. F1 shows the shortcuts.</small>
  </main>
{:else if ready}
  <main class="library">
    <div class="head">
      <h1>Jhalak</h1>
      <div class="buttons">
        <button class="main" onclick={async () => onopen(await pickFiles())}>Open a file</button>
        <button onclick={async () => onopen(await pickFolder())}>Open a comic folder</button>
        <button onclick={clear}>Clear list</button>
      </div>
    </div>
    {#each sections as [kind, list] (kind)}
      <section class={kind}>
        <h2>{kinds[kind][0]}</h2>
        <ul>
          {#each list as [path, entry] (path)}
            <li>
              <button class="card" title={path} onclick={() => onopen([path])}>
                <span class="art">
                  <Icon name={kinds[kind][1]} size={32} />
                  {#if kind === 'document'}
                    <Preview {path} />
                    <span class="type">{extOf(path)}</span>
                  {:else}
                    <img src={thumbUrl(path)} alt="" loading="lazy" onerror={(e) => (e.currentTarget as HTMLImageElement).remove()} />
                  {/if}
                  {#if entry.at !== undefined && entry.of}<span class="done" style:width="{Math.min(100, (entry.at / entry.of) * 100)}%"></span>{/if}
                </span>
                <span class="name">{nameOf(path)}</span>
                <span class="when">{progress(entry)}</span>
              </button>
              <button class="remove" aria-label="Remove {nameOf(path)} from the library" title="Remove from the library" onclick={() => remove(path)}><Icon name="close" size={14} /></button>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </main>
{/if}
<Dialog bind:this={dialog} />

<style>
  main { flex: 1; min-height: 0; }
  .welcome { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding-bottom: 44px; }
  h1 { margin: 12px 0 0; font: 46px/1.3 Righteous, sans-serif; }
  p { margin: 0 0 12px; opacity: 0.8; }
  small { opacity: 0.55; }
  .buttons { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  .buttons button { height: 44px; padding: 0 22px; border: 1px solid var(--line-strong); border-radius: 12px; background: transparent; font-weight: 500; }
  .buttons button:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
  .buttons .main { border-color: transparent; background: var(--accent); color: var(--on-accent); font-weight: 600; }
  .buttons .main:hover { background: var(--accent); filter: brightness(1.08); }

  .library { overflow-y: auto; padding: 8px 32px 32px; }
  .head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
  .head h1 { margin: 0; font-size: 34px; }
  h2 { margin: 24px 0 12px; font: 22px/1.3 Gloock, serif; }
  ul { margin: 0; padding: 0; list-style: none; display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 16px; }
  .video ul { grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
  li { position: relative; min-width: 0; }
  .card { width: 100%; padding: 6px; display: flex; flex-direction: column; gap: 4px; border: 0; border-radius: 16px; background: transparent; text-align: left; }
  .card:hover { background: var(--panel); }
  .art { position: relative; display: grid; place-items: center; aspect-ratio: 3 / 4; border-radius: 12px; overflow: hidden; background: var(--chip); }
  .video .art { aspect-ratio: 16 / 9; }
  .image .art { aspect-ratio: 1; }
  .type { position: absolute; right: 6px; bottom: 8px; z-index: 1; padding: 2px 7px; border-radius: 6px; background: rgba(10, 5, 22, 0.8); color: #fff; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; }
  .document .art { aspect-ratio: 4 / 3; }
  .pdf .art img { background: #fff; }
  .art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: top; }
  .done { position: absolute; left: 0; bottom: 0; height: 4px; background: var(--accent); }
  .name { font-size: 13px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .when { font-size: 12px; opacity: 0.65; }
  .remove {
    position: absolute; top: 12px; right: 12px; width: 28px; height: 28px; display: grid; place-items: center;
    border: 0; border-radius: 50%; background: rgba(10, 5, 22, 0.75); color: #fff; opacity: 0;
  }
  li:hover .remove, .remove:focus-visible { opacity: 1; }
</style>
