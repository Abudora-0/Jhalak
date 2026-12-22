<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { open as pickFile, save as pickSave } from '@tauri-apps/plugin-dialog';
  import { onMount, tick } from 'svelte';
  import Dialog from '../lib/Dialog.svelte';
  import { fileUrl, folderOf, nameOf, siblings, stemOf, type OpenFile } from '../lib/file';
  import Icon from '../lib/Icon.svelte';
  import type { IconName } from '../lib/icons';
  import TitleBar from '../lib/TitleBar.svelte';
  import Toast from '../lib/Toast.svelte';
  import { openPdf, type OpenPdf } from './engine';
  import './layers.css';
  import { reorder, type Mark, type PageRef } from './marks';
  import Page, { type Tool } from './Page.svelte';
  import PasswordDialog from './PasswordDialog.svelte';
  import Rail from './Rail.svelte';
  import { mergeBoxes, type Box } from './rects';
  import { findIn, indexPage, type PageText, type Piece } from './search';
  import SignDialog, { type Signature } from './SignDialog.svelte';

  let { file, onswitch }: { file: OpenFile; onswitch: (path: string) => void } = $props();
  const win = getCurrentWindow();

  const PT = 96 / 72; // CSS pixels per point at 100%
  const GAP = 20;
  const tools: { id: Exclude<Tool, null>; label: string; icon: IconName }[] = [
    { id: 'highlight', label: 'Highlight', icon: 'highlight' }, { id: 'text', label: 'Add text', icon: 'text' },
    { id: 'draw', label: 'Draw', icon: 'draw' }, { id: 'sign', label: 'Sign', icon: 'sign' },
  ];
  const markers = ['#ffd1e8', '#fff0a3', '#c4f5de', '#d9ceff'];
  const inks = ['#1b0f31', '#2330b8', '#d8345f', '#1f9c8a'];

  let docs = $state.raw<OpenPdf[]>([]);
  let pages = $state.raw<PageRef[]>([]);
  let past = $state.raw<PageRef[][]>([]);
  let future = $state.raw<PageRef[][]>([]);
  let sizes = $state.raw<Record<string, { w: number; h: number }>>({}); // points, by "source:index", before added turns
  let savedPages = $state.raw<PageRef[]>([]);
  let formsChanged = $state(false);
  let saveTo = $state<string | null>(null); // set by the first save
  let saving = $state(false);
  let failure = $state('');

  let zoom = $state(1);
  let area = $state<HTMLElement>();
  let top = $state(0);
  let areaW = $state(0);
  let areaH = $state(0);

  let tool = $state<Tool>(null);
  let marker = $state(markers[0]);
  let pen = $state({ draw: inks[1], text: inks[0], width: 2, size: 14 });
  let stamp = $state.raw<Signature | null>(null);
  let selected = $state<string | null>(null);

  let searching = $state(false);
  let query = $state('');
  let texts = $state.raw<Record<string, PageText>>({});
  let hit = $state(0);
  let searchBox = $state<HTMLInputElement>();

  let dialog: Dialog;
  let password: PasswordDialog;
  let signer: SignDialog;
  let toast: Toast;
  const views: Record<string, Page | undefined> = {};

  const key = (p: PageRef) => `${p.source}:${p.index}`;
  const scale = $derived(zoom * PT);
  const layout = $derived.by(() => {
    let y = GAP;
    let widest = 0;
    const list = pages.map((p) => {
      const base = sizes[key(p)] ?? sizes['0:0'] ?? { w: 612, h: 792 };
      const [w, h] = p.turn % 180 ? [base.h, base.w] : [base.w, base.h];
      const box = { y, w: Math.round(w * scale), h: Math.round(h * scale) };
      y += box.h + GAP;
      widest = Math.max(widest, box.w);
      return box;
    });
    return { list, height: y, width: widest };
  });
  const near = $derived.by(() => {
    const out: number[] = [];
    layout.list.forEach((b, i) => { if (b.y + b.h > top - areaH * 0.6 && b.y < top + areaH * 1.6) out.push(i); });
    return out;
  });
  const current = $derived.by(() => {
    const middle = top + areaH * 0.4;
    const i = layout.list.findIndex((b) => b.y + b.h + GAP > middle);
    return i < 0 ? Math.max(0, pages.length - 1) : i;
  });
  const canEdit = $derived(pages.length > 0 && !docs[0].locked);
  const dirty = $derived(pages !== savedPages || formsChanged);

  const matches = $derived.by(() => {
    if (!searching || !query.trim()) return [];
    return pages.flatMap((p, i) => findIn(texts[key(p)] ?? { text: '', starts: [], lengths: [] }, query).map((pieces) => ({ page: i, pieces })));
  });
  const hitsByPage = $derived.by(() => {
    const map: Record<number, { list: Piece[][]; first: number }> = {};
    matches.forEach((m, n) => { (map[m.page] ??= { list: [], first: n }).list.push(m.pieces); });
    return map;
  });

  const ink = $derived(tool === 'highlight' ? marker : tool === 'draw' ? pen.draw : pen.text);

  const linkService = {
    externalLinkEnabled: true,
    addLinkAttributes(link: HTMLAnchorElement, url: string) {
      link.href = url;
      link.title = url;
      link.onclick = () => { followLink(url); return false; };
    },
    getDestinationHash: () => '#',
    getAnchorUrl: () => '#',
    executeNamedAction(action: string) {
      const to = { NextPage: current + 1, PrevPage: current - 1, FirstPage: 0, LastPage: pages.length - 1 }[action];
      if (to !== undefined) go(to);
    },
    executeSetOCGState() {},
    async goToDestination(dest: string | unknown[]) {
      const doc = docs[0].proxy;
      const target = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
      if (!target) return;
      const ref = target[0];
      const index = typeof ref === 'number' ? ref : await doc.getPageIndex(ref as Parameters<typeof doc.getPageIndex>[0]);
      go(pages.findIndex((p) => p.source === 0 && p.index === index));
    },
  };
  async function followLink(url: string) {
    const answer = await dialog.open({ title: 'Open this link?', body: url, choices: [{ label: 'Open in browser', value: 'open', look: 'main' }] });
    if (answer) invoke('open_link', { url }).catch((e) => toast.show(String(e), true));
  }

  async function readBytes(path: string) {
    const reply = await fetch(fileUrl(path));
    if (!reply.ok) throw new Error('The file could not be read.');
    return new Uint8Array(await reply.arrayBuffer());
  }
  async function add(path: string): Promise<PageRef[]> {
    const doc = await openPdf(await readBytes(path), (wrong) => password.ask(wrong));
    const source = docs.length;
    const first = (await doc.proxy.getPage(1)).getViewport({ scale: 1 });
    sizes = { ...sizes, [`${source}:0`]: { w: first.width, h: first.height } };
    (doc.proxy.annotationStorage as { onSetModified: (() => void) | null }).onSetModified = () => { formsChanged = true; };
    if (doc.locked && source > 0) throw new Error(`${nameOf(path)} is protected against changes, so it cannot be merged.`);
    docs = [...docs, doc];
    measure(doc, source).catch(() => {}); // the window may close first
    return Array.from({ length: doc.proxy.numPages }, (_, index) => ({ id: crypto.randomUUID(), source, index, turn: 0, marks: [] }));
  }
  /** Learns the size of every page in the background, then lays them out once. */
  async function measure(doc: OpenPdf, source: number) {
    const found: typeof sizes = {};
    for (let i = 1; i < doc.proxy.numPages; i++) {
      const v = (await doc.proxy.getPage(i + 1)).getViewport({ scale: 1 });
      found[`${source}:${i}`] = { w: v.width, h: v.height };
    }
    const anchor = current;
    const offset = top - (layout.list[anchor]?.y ?? 0);
    sizes = { ...sizes, ...found };
    await tick();
    if (area) area.scrollTop = (layout.list[anchor]?.y ?? 0) + offset;
  }

  onMount(() => {
    win.setTitle(file.name);
    (async () => {
      try {
        pages = savedPages = await add(file.path);
        if (docs[0].locked) toast.show('The owner of this PDF does not allow changes');
        const width = sizes['0:0'].w * PT;
        if (width > areaW - 40) zoom = Math.max(0.25, (areaW - 40) / width);
      } catch (e) {
        failure = e instanceof Error ? e.message : String(e);
      }
    })();
    const unlisten = win.onCloseRequested(async (e) => { if (!(await mayLeave())) e.preventDefault(); });
    // A newer version on disk replaces what is shown, but never unsaved work
    const relisten = win.listen('reopened', async () => {
      finishTyping();
      if (dirty || saving || !docs.length) return;
      const [now, old] = [await readBytes(file.path), docs[0].bytes];
      if (!dirty && (now.length !== old.length || now.some((b, i) => b !== old[i]))) onswitch(file.path);
    });
    return () => { unlisten.then((stop) => stop()); relisten.then((stop) => stop()); docs.forEach((d) => d.proxy.loadingTask.destroy()); };
  });

  /** Text and form fields hand over what was typed when they lose the focus. */
  const finishTyping = () => (document.activeElement as HTMLElement | null)?.blur();

  async function mayLeave(): Promise<boolean> {
    finishTyping();
    if (!dirty) return true;
    const answer = await dialog.open({
      title: 'Save your changes?', body: `${nameOf(saveTo ?? file.path)} has changes that are not saved.`,
      choices: [{ label: 'Discard', value: 'discard', look: 'danger' }, { label: 'Save', value: 'save', look: 'main' }],
    });
    return answer === 'discard' || (answer === 'save' && (await save()));
  }
  /** Goes to the next or previous PDF in the folder. */
  async function step(by: number) {
    const { paths, index } = await siblings(file.path);
    const next = paths[index + by];
    if (!next) toast.show(by > 0 ? 'This is the last PDF in the folder' : 'This is the first PDF in the folder');
    else if (await mayLeave()) onswitch(next);
  }

  // Every edit replaces the page list, so undo is a list of older lists
  function commit(next: PageRef[]) {
    past = [...past.slice(-99), pages];
    future = [];
    pages = next;
  }
  function undo() { if (past.length) { future = [pages, ...future]; pages = past[past.length - 1]; past = past.slice(0, -1); selected = null; } }
  function redo() { if (future.length) { past = [...past, pages]; pages = future[0]; future = future.slice(1); selected = null; } }

  const edit = (id: string, change: (marks: Mark[]) => Mark[]) => commit(pages.map((p) => (p.id === id ? { ...p, marks: change(p.marks) } : p)));
  const change = (page: PageRef, id: string, mark: Mark | null) => edit(page.id, (all) => (mark ? all.map((m) => (m.id === id ? mark : m)) : all.filter((m) => m.id !== id)));
  function removeSelected() {
    const page = pages.find((p) => p.marks.some((m) => m.id === selected));
    if (page) change(page, selected!, null);
    selected = null;
  }

  function go(index: number) {
    if (area && layout.list[index]) area.scrollTo({ top: layout.list[index].y - GAP });
  }
  async function setZoom(next: number, at = areaH / 2) {
    const anchor = layout.list.findIndex((b) => b.y + b.h + GAP > top + at);
    const box = layout.list[anchor];
    const share = box ? (top + at - box.y) / box.h : 0;
    zoom = Math.min(6, Math.max(0.2, next));
    await tick();
    const after = layout.list[anchor];
    if (area && after) area.scrollTop = after.y + share * after.h - at;
  }
  const fitWidth = () => { const b = layout.list[current]; if (b) setZoom((zoom * (areaW - 40)) / b.w); };
  function rotate(index: number) {
    const id = pages[index]?.id;
    commit(pages.map((p) => (p.id === id ? { ...p, turn: (p.turn + 90) % 360 } : p)));
  }
  async function move(id: string, to: number) {
    const next = reorder(pages, id, to);
    if (next.every((p, i) => p === pages[i])) return;
    commit(next);
    await tick();
    go(next.findIndex((p) => p.id === id));
  }
  async function merge(after: number) {
    const picked = await pickFile({ multiple: true, title: 'Merge PDF files', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!picked?.length) return;
    try {
      const extra: PageRef[] = [];
      for (const path of picked) extra.push(...(await add(path)));
      commit([...pages.slice(0, after + 1), ...extra, ...pages.slice(after + 1)]);
      await tick();
      go(after + 1);
      if (searching) readTexts();
      toast.show(`Added ${extra.length} ${extra.length === 1 ? 'page' : 'pages'}`);
    } catch (e) {
      toast.show(e instanceof Error ? e.message : String(e), true);
    }
  }

  function highlightSelection() {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    const boxes: Box[] = [];
    const range = sel.getRangeAt(0);
    const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
    // Text nodes only: element boxes would cover whole pages
    for (let node: Node | null = walker.currentNode; node; node = walker.nextNode()) {
      if (node.nodeType !== Node.TEXT_NODE || !range.intersectsNode(node) || !node.parentElement?.closest('.textLayer')) continue;
      const part = document.createRange();
      part.setStart(node, node === range.startContainer ? range.startOffset : 0);
      part.setEnd(node, node === range.endContainer ? range.endOffset : node.textContent!.length);
      if (part.toString().trim()) boxes.push(...part.getClientRects());
    }
    const origin = area!.getBoundingClientRect();
    let next = pages;
    for (const i of near) {
      const b = layout.list[i];
      const inside = boxes.filter((r) => { const y = (r.top + r.bottom) / 2 - origin.top + top; return y >= b.y && y <= b.y + b.h; });
      const quads = inside.length ? views[pages[i].id]?.quads(mergeBoxes(inside)) : undefined;
      if (quads?.length) next = next.map((p, n) => (n === i ? { ...p, marks: [...p.marks, { id: crypto.randomUUID(), type: 'highlight', quads, color: marker }] } : p));
    }
    sel.removeAllRanges();
    if (next === pages) return false;
    commit(next);
    return true;
  }
  function pick(id: Exclude<Tool, null>) {
    selected = null;
    if (id === 'highlight' && highlightSelection()) return;
    if (tool === id) tool = null;
    else if (id === 'sign') signer.open();
    else tool = id;
  }

  async function openSearch() {
    searching = true;
    await tick();
    searchBox?.select();
    await readTexts();
  }
  async function readTexts() {
    const found: typeof texts = {};
    let shown = performance.now();
    for (const p of pages) {
      if (texts[key(p)]) continue;
      const content = await (await docs[p.source].proxy.getPage(p.index + 1)).getTextContent();
      found[key(p)] = indexPage(content.items.filter((i) => 'str' in i));
      // Every update searches all pages again, so long files get a few a second
      if (performance.now() - shown > 300) { texts = { ...texts, ...found }; shown = performance.now(); }
    }
    texts = { ...texts, ...found };
  }
  function goToHit(n: number) {
    if (!matches.length) return;
    hit = (n + matches.length) % matches.length;
    const m = matches[hit];
    if (!near.includes(m.page)) go(m.page);
    // The page may need a moment to draw before the match has a place
    const until = Date.now() + 1500;
    const look = () => {
      const el = area?.querySelector('.hit.now');
      if (el) el.scrollIntoView({ block: 'center', inline: 'nearest' });
      else if (Date.now() < until) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }

  async function save(): Promise<boolean> {
    if (saving || !canEdit) return false;
    finishTyping();
    let dest = saveTo;
    if (!dest) {
      const answer = await dialog.open({
        title: 'Save as a copy?', body: `A copy leaves ${file.name} as it was. Overwriting replaces it.`,
        choices: [{ label: 'Overwrite', value: 'overwrite', look: 'danger' }, { label: 'Save a copy', value: 'copy', look: 'main' }],
      });
      if (!answer) return false;
      dest = answer === 'overwrite' ? file.path : await pickSave({
        title: 'Save a copy', defaultPath: `${folderOf(file.path)}\\${stemOf(file.path)} copy.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (!dest) return false;
    }
    saving = true;
    const state = pages;
    try {
      const sources = await Promise.all(docs.map(async (d) => ({
        password: d.password,
        bytes: d.proxy.annotationStorage.size ? await d.proxy.saveDocument() : d.bytes,
      })));
      const { buildPdf } = await import('./export');
      const font = async () => new Uint8Array(await invoke<ArrayBuffer>('unicode_font'));
      const bytes = await buildPdf(sources, state, font);
      await invoke('write_pdf', bytes, { headers: { path: encodeURIComponent(dest) } });
      saveTo = dest;
      savedPages = state;
      formsChanged = false;
      toast.show(`Saved ${nameOf(dest)}`);
      return true;
    } catch (e) {
      toast.show(`Could not save. ${e instanceof Error ? e.message : e}`, true);
      return false;
    } finally {
      saving = false;
    }
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.defaultPrevented) return;
    const typing = (e.target as HTMLElement).matches?.('input, textarea, select');
    const k = e.key.toLowerCase();
    if (e.ctrlKey) {
      const run = { s: save, f: openSearch, z: e.shiftKey ? redo : undo, y: redo, '+': () => setZoom(zoom * 1.2), '=': () => setZoom(zoom * 1.2), '-': () => setZoom(zoom / 1.2), '0': () => setZoom(1), pagedown: () => step(1), pageup: () => step(-1) }[k];
      if (!run || (typing && (k === 'z' || k === 'y'))) return;
      e.preventDefault();
      run();
    } else if (e.key === 'Escape') {
      if (searching) searching = false;
      else if (tool) tool = null;
      else selected = null;
    } else if (typing) return;
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) removeSelected();
    else {
      const onButton = (e.target as HTMLElement).matches?.('button, a');
      const page = areaH * 0.9;
      const by = { ArrowDown: [0, 60], ArrowUp: [0, -60], ArrowRight: [60, 0], ArrowLeft: [-60, 0], ' ': [0, e.shiftKey ? -page : page] }[e.key];
      if (by && !e.altKey && !(e.key === ' ' && onButton)) { e.preventDefault(); area?.scrollBy(by[0], by[1]); }
      const to = { PageDown: current + 1, PageUp: current - 1, Home: 0, End: pages.length - 1 }[e.key];
      if (to !== undefined) { e.preventDefault(); go(Math.min(pages.length - 1, Math.max(0, to))); }
    }
  }
  function onwheel(e: WheelEvent) {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(zoom * Math.exp(-e.deltaY * 0.0015), e.clientY - area!.getBoundingClientRect().top);
  }
</script>

<svelte:window {onkeydown} />
<TitleBar name={nameOf(saveTo ?? file.path)} detail={pages.length ? `${pages.length} ${pages.length === 1 ? 'page' : 'pages'}${dirty ? ', edited' : ''}` : ''} look="light" />

<div class="bar">
  {#each tools as t (t.id)}
    <button class={['tool', { on: tool === t.id }]} aria-pressed={tool === t.id} disabled={!canEdit} title={t.label} onclick={() => pick(t.id)}><Icon name={t.icon} /><span>{t.label}</span></button>
  {/each}
  <i></i>
  <button class="icon-btn" aria-label="Rotate page" title="Rotate page" disabled={!canEdit} onclick={() => rotate(current)}><Icon name="rotate" /></button>
  <button class={['icon-btn', { on: searching }]} aria-label="Search in document" title="Search (Ctrl+F)" disabled={!pages.length} onclick={() => (searching ? (searching = false) : openSearch())}><Icon name="search" /></button>
  <div class="space"></div>
  <button class="icon-btn" aria-label="Zoom out" title="Zoom out (Ctrl -)" onclick={() => setZoom(zoom / 1.2)}><Icon name="minus" /></button>
  <button class="percent" aria-label="Fit width" title="Fit width" onclick={fitWidth}>{Math.round(zoom * 100)}%</button>
  <button class="icon-btn" aria-label="Zoom in" title="Zoom in (Ctrl +)" onclick={() => setZoom(zoom * 1.2)}><Icon name="plus" /></button>
  <span class="count">Page {pages.length ? current + 1 : 0} of {pages.length}</span>
  <button class="save" disabled={!canEdit || saving} title="Save (Ctrl+S)" onclick={save}><Icon name="save" /><span>{saving ? 'Saving...' : 'Save'}</span></button>
</div>

<div class="body">
  {#if failure}
    <p class="failure">{failure}</p>
  {:else}
    <Rail {pages} {docs} {current} {canEdit} onpick={go} onmove={move} onmerge={merge} onrotate={rotate} />
    <div class="wrap">
      <div class={['area', { highlighting: tool === 'highlight' }]} bind:this={area} bind:clientWidth={areaW} bind:clientHeight={areaH} onscroll={() => (top = area!.scrollTop)} {onwheel}
        role="presentation" onpointerup={() => { if (tool === 'highlight') setTimeout(highlightSelection); }}>
        <div class="sheet" style:height="{layout.height}px" style:min-width="{layout.width + 40}px">
          {#each near as i (pages[i].id)}
            <div class="slot" style:top="{layout.list[i].y}px" style:width="{layout.list[i].w}px" style:height="{layout.list[i].h}px">
              <Page bind:this={views[pages[i].id]} page={pages[i]} doc={docs[pages[i].source]} {scale} {tool} {pen} {stamp} {selected} {linkService}
                hits={hitsByPage[i]?.list ?? []} current={hit - (hitsByPage[i]?.first ?? 0)}
                onadd={(m) => { edit(pages[i].id, (all) => [...all, m]); if (m.type === 'sign') tool = null; }}
                onchange={(id, m) => change(pages[i], id, m)} onselect={(id) => (selected = id)} />
            </div>
          {/each}
        </div>
      </div>

      {#if tool && tool !== 'sign'}
        <div class="options" role="toolbar" aria-label="Tool options">
          {#each tool === 'highlight' ? markers : inks as c (c)}
            <button class="dot" aria-label="Colour {c}" aria-pressed={c === ink} style:--c={c} onclick={() => { if (tool === 'highlight') marker = c; else if (tool === 'draw') pen.draw = c; else pen.text = c; }}></button>
          {/each}
          {#if tool === 'draw'}
            {#each [1, 2, 4, 8] as w (w)}<button class="thick" aria-label="Pen width {w}" aria-pressed={pen.width === w} onclick={() => (pen.width = w)}><b style:height="{Math.max(2, w)}px"></b></button>{/each}
          {:else if tool === 'text'}
            <button class="step" aria-label="Smaller text" onclick={() => (pen.size = Math.max(6, pen.size - 2))}><Icon name="minus" size={16} /></button>
            <output>{pen.size} pt</output>
            <button class="step" aria-label="Larger text" onclick={() => (pen.size = Math.min(96, pen.size + 2))}><Icon name="plus" size={16} /></button>
          {/if}
        </div>
      {:else if tool === 'sign'}
        <div class="options">Click where the signature should go</div>
      {:else if selected}
        <div class="options"><button class="remove" onclick={removeSelected}><Icon name="trash" size={18} />Remove</button></div>
      {/if}

      {#if searching}
        <div class="search" role="search">
          <Icon name="search" size={18} />
          <input bind:this={searchBox} bind:value={query} aria-label="Search in document" placeholder="Search" spellcheck="false" oninput={() => { hit = 0; if (matches.length) goToHit(0); }}
            onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); goToHit(hit + (e.shiftKey ? -1 : 1)); } }} />
          <output>{query.trim() ? (matches.length ? `${hit + 1} of ${matches.length}` : 'No matches') : ''}</output>
          <button class="step" aria-label="Previous match" disabled={!matches.length} onclick={() => goToHit(hit - 1)}><Icon name="up" size={16} /></button>
          <button class="step" aria-label="Next match" disabled={!matches.length} onclick={() => goToHit(hit + 1)}><Icon name="down" size={16} /></button>
          <button class="step" aria-label="Close search" onclick={() => (searching = false)}><Icon name="close" size={16} /></button>
        </div>
      {/if}
    </div>
  {/if}
</div>

<Dialog bind:this={dialog} />
<PasswordDialog bind:this={password} />
<SignDialog bind:this={signer} onuse={(s) => { stamp = s; tool = 'sign'; }} />
<Toast bind:this={toast} />

<style>
  .bar { height: 62px; flex: none; display: flex; align-items: center; gap: 6px; padding: 0 16px; background: #fff; border-top: 1px solid #e4e1ee; border-bottom: 1px solid #d5d1e4; container-type: inline-size; }
  .tool, .save { height: 44px; flex: none; display: inline-flex; align-items: center; gap: 8px; padding: 0 14px; border: 0; border-radius: 12px; background: transparent; white-space: nowrap; }
  .tool:hover:not(.on, :disabled) { background: #efedf6; }
  .tool.on { background: var(--accent); color: #fff; }
  i { width: 1px; height: 28px; margin: 0 8px; background: #d5d1e4; }
  .space { flex: 1; }
  .percent { min-width: 48px; height: 44px; padding: 0; border: 0; border-radius: 12px; background: transparent; font-size: 13px; }
  .percent:hover { background: #efedf6; }
  .count { padding: 0 12px; font-size: 13px; white-space: nowrap; }
  .save { padding: 0 18px; background: #1b0f31; color: #fff; font-weight: 500; }
  .save:hover:not(:disabled) { background: #33205a; }
  @container (max-width: 900px) { .tool span { display: none; } }
  @container (max-width: 700px) { .count, .save span, i { display: none; } }
  .body { flex: 1; min-height: 0; display: flex; }
  .failure { margin: auto; padding: 0 40px; text-align: center; }
  .wrap { flex: 1; min-width: 0; position: relative; }
  .area { position: absolute; inset: 0; overflow: auto; overflow-anchor: none; }
  .sheet { position: relative; }
  .slot { position: absolute; left: 50%; transform: translateX(-50%); }
  .options, .search {
    position: absolute; top: 14px; display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 0 12px; border-radius: 16px;
    background: #fff; border: 1px solid var(--line); box-shadow: 0 10px 30px rgba(27, 15, 49, 0.16); font-size: 13px;
  }
  .options { left: 50%; transform: translateX(-50%); }
  .search { right: 24px; }
  .search input { width: 180px; height: 36px; border: 0; background: transparent; color: inherit; font: inherit; outline: none; user-select: text; }
  .search output { min-width: 72px; text-align: right; opacity: 0.7; white-space: nowrap; }
  .dot { width: 28px; height: 28px; padding: 0; border-radius: 50%; border: 1px solid rgba(27, 15, 49, 0.18); background: var(--c); outline-offset: 2px; }
  .dot[aria-pressed='true'] { outline: 2px solid var(--accent); }
  .thick, .step { width: 34px; height: 34px; padding: 0; display: grid; place-items: center; border: 0; border-radius: 10px; background: transparent; }
  .thick b { width: 18px; border-radius: 4px; background: currentColor; }
  .thick[aria-pressed='true'] { background: #e1ddee; }
  .thick:hover, .step:hover:not(:disabled) { background: #efedf6; }
  .remove { height: 36px; display: flex; align-items: center; gap: 8px; padding: 0 10px; border: 0; border-radius: 10px; background: transparent; }
  .remove:hover { background: #fbe4ec; color: #b3204a; }
</style>
