<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { onMount, tick, untrack } from 'svelte';
  import Dialog from '../lib/Dialog.svelte';
  import { extOf, fileUrl, folderOf, nameOf, nowShowing, openFiles, siblings, type OpenFile } from '../lib/file';
  import Icon from '../lib/Icon.svelte';
  import { opened } from '../lib/library';
  import TitleBar from '../lib/TitleBar.svelte';
  import Toast from '../lib/Toast.svelte';
  import { pinch, zoomFactor } from '../lib/zoom';
  import FindBar from './FindBar.svelte';
  import Grid from './Grid.svelte';
  import { tableSheet, type Sheet } from './table';
  import { codeType, docType, isPaper } from './types';

  let { file }: { file: OpenFile } = $props();
  const win = getCurrentWindow();

  // svelte-ignore state_referenced_locally
  let path = $state(file.path);
  let paths = $state<string[]>([]);
  let loading = $state(true);
  let problem = $state('');
  let cut = $state(false);
  let text = $state.raw(''); // what Copy takes
  let code = $state.raw<string | null>(null); // highlighted HTML
  let sheets = $state.raw<Sheet[]>([]);
  let sheet = $state(0);
  let finding = $state(false);
  let zoom = $state(1);
  let wrapping = $state(localStorage.getItem('doc-wrap'));
  let area = $state<HTMLDivElement>();
  let paper = $state<HTMLDivElement>(); // Word and Markdown are drawn into it
  let find = $state<FindBar>();
  let dialog: Dialog;
  let toast: Toast;
  let loaded = ''; // the file and its time stamp, so a save in an editor shows up
  let turn = 0;

  const type = $derived(docType(path));
  const index = $derived(paths.indexOf(path));
  const lines = $derived(type === 'code' ? text.split('\n').length - (text.endsWith('\n') ? 1 : 0) : 0);
  const numbers = $derived(Array.from({ length: lines }, (_, i) => i + 1).join('\n'));
  const wrap = $derived(wrapping ? wrapping === 'on' : extOf(path) === 'txt');

  async function load() {
    const mine = ++turn;
    const current = path;
    const late = () => mine !== turn;
    loaded = current + (await invoke<string>('stamp', { path: current }));
    const same = untrack(() => !loading);
    const at = same ? area?.scrollTop : 0;
    try {
      const kind = docType(current);
      if (kind === 'word') {
        const [{ renderAsync }, bytes] = await Promise.all([import('docx-preview'), invoke<ArrayBuffer>('read_word', { path: current })]);
        if (late()) return;
        loading = false;
        await tick();
        // Drawn aside first, so an earlier file never ends up in this window
        const page = document.createElement('div');
        await renderAsync(bytes, page, undefined, { renderAltChunks: false, useBase64URL: true });
        if (late()) return;
        paper!.replaceChildren(...page.childNodes);
        const width = paper!.querySelector<HTMLElement>('section')?.offsetWidth;
        if (!same && width && area) zoom = Math.min(1, (area.clientWidth - 48) / width);
        text = '';
      } else if (kind === 'sheet') {
        const out = await invoke<Sheet[]>('read_workbook', { path: current });
        if (late()) return;
        sheets = out;
        if (!same) sheet = 0;
      } else if (kind !== 'oldWord') {
        const out = await invoke<{ text: string; cut: boolean }>('read_text', { path: current });
        if (late()) return;
        text = out.text.replace(/\r\n?/g, '\n');
        cut = out.cut;
        if (kind === 'table') {
          sheets = [tableSheet(text, extOf(current) === 'tsv')];
          sheet = 0;
        } else if (kind === 'markdown') {
          const { render } = await import('./markdown');
          const html = render(text);
          if (late()) return;
          loading = false;
          await tick();
          paper!.innerHTML = html;
          await showPictures(current);
        } else {
          const { highlight } = await import('./highlight');
          if (late()) return;
          code = highlight(text, codeType(current));
        }
      }
      problem = '';
    } catch (e) {
      if (late()) return;
      problem = String(e instanceof Error ? e.message : e);
    }
    loading = false;
    await tick();
    if (area) {
      area.scrollTop = at ?? 0;
      if (!same) area.focus();
    }
  }

  /** Pictures that lie next to a Markdown file. */
  async function showPictures(current: string) {
    const images = [...paper!.querySelectorAll('img')].filter((i) => !/^(data|https?|blob):/i.test(i.getAttribute('src') ?? ''));
    if (!images.length) return;
    const sources = images.map((i) => decodeURIComponent(i.getAttribute('src') ?? ''));
    const found = await invoke<(string | null)[]>('document_pictures', { path: current, sources });
    images.forEach((image, i) => { if (found[i]) image.src = fileUrl(found[i]); });
  }

  $effect(() => {
    const current = path;
    document.documentElement.classList.toggle('light', isPaper(current));
    win.setTitle(nameOf(current));
    untrack(() => {
      loading = true;
      finding = false;
      code = null;
      text = '';
      cut = false;
      sheets = [];
      zoom = 1;
      load();
    });
  });

  async function reload() {
    if (loaded !== path + (await invoke<string>('stamp', { path }))) load();
  }

  onMount(() => {
    siblings(path).then((folder) => {
      paths = folder.paths;
      path = paths[folder.index];
    });
    const stops = [win.listen('reopened', reload), win.onFocusChanged(({ payload }) => { if (payload) reload(); })];
    return () => stops.forEach((s) => s.then((stop) => stop()));
  });

  async function step(by: number) {
    if (paths.length < 2) return;
    const next = paths[(index + by + paths.length) % paths.length];
    await nowShowing(next);
    path = next;
    opened(next, 'document');
  }

  const setZoom = (to: number) => (zoom = Math.min(4, Math.max(0.3, to)));

  function onwheel(e: WheelEvent) {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(zoom * zoomFactor(e));
  }

  function toggleWrap() {
    wrapping = wrap ? 'off' : 'on';
    localStorage.setItem('doc-wrap', wrapping);
  }

  async function openSearch() {
    finding = true;
    await tick();
    find?.focus();
  }

  async function copyAll() {
    const all = type === 'sheet' || type === 'table'
      ? sheets[sheet].rows.map((row) => row.map((cell) => cell?.t ?? '').join('\t')).join('\n')
      : text || paper?.innerText || '';
    try {
      await navigator.clipboard.writeText(all);
      toast.show('Copied');
    } catch (e) {
      toast.show(`Could not copy. ${e instanceof Error ? e.message : e}`, true);
    }
  }

  const openElsewhere = () => invoke('open_with', { path }).catch((e) => toast.show(String(e), true));

  async function follow(e: MouseEvent) {
    const link = (e.target as Element).closest('a');
    if (!link) return;
    e.preventDefault();
    const href = link.getAttribute('href') ?? '';
    if (/^(https?:|mailto:)/i.test(href)) {
      const answer = await dialog.open({ title: 'Open this link?', body: href, choices: [{ label: 'Open in browser', value: 'open', look: 'main' }] });
      if (answer) invoke('open_link', { url: href }).catch((why) => toast.show(String(why), true));
    } else if (href.startsWith('#')) {
      const id = decodeURIComponent(href.slice(1));
      paper?.querySelector(`[id="${CSS.escape(id)}"], [name="${CSS.escape(id)}"]`)?.scrollIntoView();
    } else if (href && !/^[a-z]+:/i.test(href)) {
      const beside = `${folderOf(path)}\\${decodeURIComponent(href.split('#')[0]).replaceAll('/', '\\')}`;
      const refused = await openFiles([beside]);
      if (refused.length) toast.show('That file could not be opened', true);
    }
  }

  function selectAll() {
    const content = paper ?? area?.querySelector('pre.code, table');
    if (content) getSelection()?.selectAllChildren(content);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.altKey || (e.target as HTMLElement).matches?.('input')) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey) {
      const run = { f: openSearch, a: selectAll, '+': () => setZoom(zoom * 1.15), '=': () => setZoom(zoom * 1.15), '-': () => setZoom(zoom / 1.15), '0': () => setZoom(1), pageup: () => step(-1), pagedown: () => step(1) }[k];
      if (run) { e.preventDefault(); run(); }
    } else if (k === 'w' && type === 'code') toggleWrap();
    else if (e.key === 'Escape') finding = false;
  }
</script>

<svelte:window {onkeydown} />

<TitleBar name={nameOf(path)} detail={paths.length > 1 ? `${index + 1} of ${paths.length}` : ''} look={isPaper(path) ? 'light' : 'dark'} />

<div class="bar">
  <button class="icon-btn" aria-label="Previous file" title="Previous file (Ctrl+PageUp)" disabled={paths.length < 2} onclick={() => step(-1)}><Icon name="previous" /></button>
  <button class="icon-btn" aria-label="Next file" title="Next file (Ctrl+PageDown)" disabled={paths.length < 2} onclick={() => step(1)}><Icon name="next" /></button>
  <div class="space"></div>
  <button class={['icon-btn', { on: finding }]} aria-label="Find" title="Find (Ctrl+F)" disabled={loading || !!problem || type === 'oldWord'} onclick={() => (finding ? (finding = false) : openSearch())}><Icon name="search" /></button>
  <button class="icon-btn" aria-label="Zoom out" title="Zoom out (Ctrl -)" onclick={() => setZoom(zoom / 1.15)}><Icon name="minus" /></button>
  <button class="percent" aria-label="Back to 100%" title="Back to 100% (Ctrl 0)" onclick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
  <button class="icon-btn" aria-label="Zoom in" title="Zoom in (Ctrl +)" onclick={() => setZoom(zoom * 1.15)}><Icon name="plus" /></button>
  {#if type === 'code'}
    <button class={['icon-btn', { on: wrap }]} aria-label="Wrap long lines" aria-pressed={wrap} title="Wrap long lines (W)" onclick={toggleWrap}><Icon name="wrap" /></button>
  {/if}
  <button class="icon-btn" aria-label="Copy everything" title="Copy everything" disabled={loading || !!problem || type === 'oldWord'} onclick={copyAll}><Icon name="copy" /></button>
  <button class="other" title="Edit in Word, Excel or another app" onclick={openElsewhere}><Icon name="external" />Open with</button>
</div>

<div class="middle">
  {#if finding && area}
    {#key `${path} ${sheet}`}<FindBar bind:this={find} within={area} onclose={() => (finding = false)} />{/key}
  {/if}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <div class={['area', type]} bind:this={area} tabindex="0" {onwheel} onclick={follow} {@attach pinch((factor) => setZoom(zoom * factor))}>
    {#if problem}
      <p class="note">{problem}</p>
    {:else if type === 'oldWord'}
      <p class="note">This is the old Word format (.doc), which Jhalak cannot show. Use Open with to read it in Word.</p>
    {:else if loading}
      <p class="note">Opening</p>
    {:else}
      <div class="content" style:zoom>
        {#if type === 'word' || type === 'markdown'}
          <div class="paper" bind:this={paper}></div>
        {:else if type === 'sheet' || type === 'table'}
          {#if sheets[sheet]}
            {#key `${path} ${sheet}`}<Grid sheet={sheets[sheet]} all={finding} />{/key}
          {/if}
        {:else}
          <div class={['source', { wrap }]}>
            {#if !wrap}<pre class="numbers" aria-hidden="true">{numbers}</pre>{/if}
            <!-- The highlighter escapes what it was given -->
            <pre class="code">{#if code !== null}{@html code}{:else}{text}{/if}</pre>
          </div>
        {/if}
      </div>
      {#if cut}<p class="note">Only the first 2 MB are shown. Open the file in another app to see the rest.</p>{/if}
    {/if}
  </div>
</div>

{#if sheets.length > 1}
  <div class="tabs" role="tablist" aria-label="Sheets">
    {#each sheets as s, i (s.name)}
      <button role="tab" aria-selected={i === sheet} onclick={() => (sheet = i)}>{s.name}</button>
    {/each}
  </div>
{/if}
<Dialog bind:this={dialog} />
<Toast bind:this={toast} />

<style>
  .bar { height: 56px; flex: none; display: flex; align-items: center; gap: 4px; padding: 0 12px; background: var(--titlebar); border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
  .space { flex: 1; }
  .percent { min-width: 52px; height: 44px; padding: 0; border: 0; border-radius: 12px; background: transparent; font-size: 13px; font-variant-numeric: tabular-nums; }
  .other { height: 40px; display: inline-flex; align-items: center; gap: 8px; margin-left: 8px; padding: 0 14px; border: 1px solid var(--line-strong); border-radius: 12px; background: transparent; white-space: nowrap; }
  .other:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
  .middle { flex: 1; min-height: 0; position: relative; display: flex; }
  .area { flex: 1; min-width: 0; overflow: auto; user-select: text; outline: none; touch-action: pan-x pan-y; }
  .note { margin: 40px auto; max-width: 480px; padding: 0 20px; text-align: center; opacity: 0.75; }
  .tabs { flex: none; display: flex; gap: 2px; padding: 6px 12px; overflow-x: auto; background: var(--titlebar); border-top: 1px solid var(--line); scrollbar-width: thin; }
  .tabs button { flex: none; height: 30px; padding: 0 14px; border: 0; border-radius: 8px; background: transparent; font-size: 13px; }
  .tabs button:hover { background: var(--chip); }
  .tabs button[aria-selected='true'] { background: var(--accent); color: var(--on-accent); }

  .word .content { padding: 8px 0; }
  .word .paper :global(.docx-wrapper) { padding: 16px 16px 0; background: transparent; }
  .word .paper :global(.docx-wrapper > section.docx) { margin-bottom: 16px; box-shadow: 0 6px 24px rgba(27, 15, 49, 0.14); color: #000; }

  .markdown .content { padding: 24px 20px 48px; }
  .markdown .paper { max-width: 820px; margin: 0 auto; padding: 32px 48px; border-radius: 12px; background: #fff; font-size: 15px; line-height: 1.7; overflow-wrap: break-word; }
  .paper :global(h1), .paper :global(h2) { padding-bottom: 6px; border-bottom: 1px solid #e4e1ee; line-height: 1.3; }
  .paper :global(img) { max-width: 100%; }
  .markdown .paper :global(a) { color: var(--accent); }
  .paper :global(code) { padding: 1px 5px; border-radius: 6px; background: #f1eff8; font: 0.9em Consolas, monospace; }
  .paper :global(pre) { padding: 14px 16px; border-radius: 10px; background: #f6f5fb; overflow-x: auto; }
  .paper :global(pre code) { padding: 0; background: none; }
  .markdown .paper :global(table) { border-collapse: collapse; display: block; overflow-x: auto; }
  .markdown .paper :global(th), .markdown .paper :global(td) { padding: 6px 12px; border: 1px solid #dcd8ea; }
  .paper :global(blockquote) { margin-left: 0; padding-left: 16px; border-left: 4px solid #d5d1e4; opacity: 0.85; }

  .source { display: flex; min-width: max-content; }
  .source.wrap { min-width: 0; }
  pre { margin: 0; padding: 12px 16px; font: 13px/1.6 'Cascadia Code', Consolas, monospace; tab-size: 4; }
  .numbers { position: sticky; left: 0; flex: none; text-align: right; user-select: none; background: var(--bg); color: color-mix(in srgb, var(--text) 40%, transparent); border-right: 1px solid var(--line); }
  .code { flex: 1; }
  .wrap .code { white-space: pre-wrap; overflow-wrap: anywhere; }

  /* Colours of highlighted code, dark in a code window and light inside Markdown */
  .area { --comment: #8d80b3; --keyword: #ff8fc7; --string: #a8e6a1; --number: #ffc27a; --title: #7ab8ff; --name: #7cf0c4; }
  .area.markdown { --comment: #6e6685; --keyword: #b0246b; --string: #2f7a2f; --number: #a55200; --title: #2457b8; --name: #0b7a62; }
  .area :global(:is(.hljs-comment, .hljs-quote)) { color: var(--comment); font-style: italic; }
  .area :global(:is(.hljs-keyword, .hljs-selector-tag, .hljs-doctag, .hljs-literal, .hljs-meta)) { color: var(--keyword); }
  .area :global(:is(.hljs-string, .hljs-regexp, .hljs-addition, .hljs-char)) { color: var(--string); }
  .area :global(:is(.hljs-number, .hljs-symbol, .hljs-bullet, .hljs-variable, .hljs-template-variable)) { color: var(--number); }
  .area :global(:is(.hljs-title, .hljs-section, .hljs-attr, .hljs-attribute, .hljs-selector-id, .hljs-selector-class)) { color: var(--title); }
  .area :global(:is(.hljs-built_in, .hljs-type, .hljs-name, .hljs-tag)) { color: var(--name); }
  .area :global(.hljs-deletion) { color: var(--keyword); }
</style>
