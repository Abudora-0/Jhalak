<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { open as pickFile, save as pickSave } from '@tauri-apps/plugin-dialog';
  import { onMount, tick, untrack } from 'svelte';
  import Dialog from '../lib/Dialog.svelte';
  import { fileUrl, folderOf, nameOf, siblings, stemOf, type OpenFile } from '../lib/file';
  import Icon from '../lib/Icon.svelte';
  import type { IconName } from '../lib/icons';
  import { printSheets } from '../lib/print';
  import { reached } from '../lib/library';
  import { recent } from '../lib/recent';
  import TitleBar from '../lib/TitleBar.svelte';
  import { useTab } from '../lib/tabs.svelte';
  import Toast from '../lib/Toast.svelte';
  import { pinch, zoomFactor } from '../lib/zoom';
  import { openPdf, type OpenPdf } from './engine';
  import './layers.css';
  import { reorder, type Mark, type PageRef } from './marks';
  import { findTarget, readOutline, type Entry, type Target } from './outline';
  import Page, { type Tool } from './Page.svelte';
  import PagesDialog from './PagesDialog.svelte';
  import PasswordDialog from './PasswordDialog.svelte';
  import Rail from './Rail.svelte';
  import { mergeBoxes, type Box } from './rects';
  import { findIn, indexPage, type PageText, type Piece } from './search';
  import SignDialog, { type Signature } from './SignDialog.svelte';

  let { file, onswitch }: { file: OpenFile; onswitch: (path: string) => void } = $props();
  const win = getCurrentWindow();
  const tab = useTab();

  const PT = 96 / 72; // CSS pixels per point at 100%
  const GAP = 20;
  const places = recent<number>('pdf-pages');
  const tools: { id: Exclude<Tool, null>; label: string; icon: IconName }[] = [
    { id: 'edit', label: 'Edit text', icon: 'editText' }, { id: 'highlight', label: 'Highlight', icon: 'highlight' }, { id: 'text', label: 'Add text', icon: 'text' },
    { id: 'draw', label: 'Draw', icon: 'draw' }, { id: 'sign', label: 'Sign', icon: 'sign' },
  ];
  const markers = ['#ffd1e8', '#fff0a3', '#c4f5de', '#d9ceff'];
  const inks = ['#1b0f31', '#2330b8', '#d8345f', '#1f9c8a'];

  let docs = $state.raw<OpenPdf[]>([]);
  // Shared, so a file that is still loading does not count as changed
  const none: PageRef[] = [];
  let pages = $state.raw(none);
  let past = $state.raw<PageRef[][]>([]);
  let future = $state.raw<PageRef[][]>([]);
  let sizes = $state.raw<Record<string, { w: number; h: number }>>({}); // points, by "source:index", before added turns
  let savedPages = $state.raw(none);
  let original: PageRef[] = []; // as the file was opened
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
  let hit = $state(-1); // none yet
  let searchFrom = 0; // the page to look on first
  let reading = $state(false);
  let searchBox = $state<HTMLInputElement>();
  let pageBox = $state<HTMLInputElement>();

  let outline = $state.raw<Entry[]>([]);
  let targets = $state.raw<(Target | null)[]>([]);
  let night = $state(localStorage.getItem('night') === 'on');
  let asking = $state(false); // for a page number
  let printing = $state(false);
  let full = $state(false);
  let still = $state(false); // the mouse has not moved for a while
  let stillTimer = 0;
  let zoomBefore = 1; // the zoom to go back to after full screen
  let held: number | null = null; // the page to stay on while the window changes its size
  let stopPrint = false;

  let dialog: Dialog;
  let password: PasswordDialog;
  let chooser: PagesDialog;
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
      const target = await findTarget(docs[0].proxy, dest);
      if (target) goTo(target);
    },
  };
  const whereIs = (index: number) => pages.findIndex((p) => p.source === 0 && p.index === index);
  async function goTo({ page, left, top: up }: Target) {
    const at = whereIs(page);
    if (at < 0) return toast.show('That page was removed');
    let down = 0;
    if (up !== null) {
      const p = await docs[0].proxy.getPage(page + 1);
      down = p.getViewport({ scale, rotation: (p.rotate + pages[at].turn) % 360 }).convertToViewportPoint(left ?? 0, up)[1];
    }
    const box = layout.list[at];
    // Near the top, the edge of the page is a better place to stop
    area?.scrollTo({ top: down < 120 ? box.y - GAP : box.y + Math.min(down, box.h) - 40 });
  }

  const starts = $derived(targets.map((t) => (t ? whereIs(t.page) : undefined)));
  async function readContents() {
    const { proxy } = docs[0];
    const entries = await readOutline(proxy);
    outline = entries;
    targets = await Promise.all(entries.map((e) => findTarget(proxy, e.dest).catch(() => null)));
  }
  function openEntry(e: Entry) {
    if (e.url) followLink(e.url);
    else if (e.dest) linkService.goToDestination(e.dest).catch(() => toast.show('This entry leads nowhere', true));
  }

  $effect(() => localStorage.setItem('night', night ? 'on' : 'off'));
  // The next time this file opens, it opens here
  $effect(() => {
    const p = pages[current];
    if (!p || p.source !== 0) return;
    // After an overwrite the file has the new page order
    const page = saveTo === file.path ? current : p.index;
    const timer = setTimeout(() => {
      places.set(file.path, page || null);
      if (pages.length) reached(file.path, page + 1, pages.length);
    }, 400);
    return () => clearTimeout(timer);
  });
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
    (async () => {
      try {
        pages = savedPages = original = await add(file.path);
        if (docs[0].locked) toast.show('The owner of this PDF does not allow changes');
        const width = sizes['0:0'].w * PT;
        if (width > areaW - 40) zoom = Math.max(0.25, (areaW - 40) / width);
        readContents().catch(() => {}); // a damaged outline is no reason to stop
        const last = places.get(file.path);
        if (last && last < pages.length) {
          await tick();
          go(last);
          toast.show(`Back on page ${last + 1}`);
        }
      } catch (e) {
        failure = e instanceof Error ? e.message : String(e);
      }
    })();
    const unguard = tab.guard(mayLeave, () => dirty);
    const resized = win.onResized(async () => {
      const now = await win.isFullscreen();
      if (!now && full) leaveFull();
    });
    // A newer version on disk replaces what is shown, but never unsaved work
    const unhook = tab.reopened(async () => {
      finishTyping();
      if (dirty || saving || !docs.length) return;
      const [now, old] = [await readBytes(file.path), docs[0].bytes];
      if (!dirty && (now.length !== old.length || now.some((b, i) => b !== old[i]))) onswitch(file.path);
    });
    return () => { unguard(); unhook(); resized.then((stop) => stop()); docs.forEach((d) => d.proxy.loadingTask.destroy()); };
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
    if (!area || !layout.list[index]) return;
    area.scrollTo({ top: layout.list[index].y - GAP });
    top = area.scrollTop; // the scroll event comes a frame later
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
  function fits(index: number) {
    const b = layout.list[index] ?? { w: 1, h: 1 };
    const width = (zoom * (areaW - 40)) / b.w;
    return { width, page: Math.min(width, (zoom * (areaH - 2 * GAP)) / b.h) };
  }
  /** The width first, then the whole page, and back. */
  async function fit() {
    const page = current;
    const to = fits(page);
    if (Math.abs(zoom - to.width) > 0.004 || to.width === to.page) return setZoom(to.width);
    await setZoom(to.page);
    go(page);
  }

  async function toggleFull() {
    if (!pages.length) return;
    if (full) return leaveFull();
    finishTyping();
    tool = null;
    zoomBefore = zoom;
    held = current;
    full = true;
    await win.setFullscreen(true);
    toast.show('Esc leaves full screen');
  }
  function leaveFull() {
    held = current;
    full = false;
    win.setFullscreen(false);
  }
  // The window takes its new size in a few steps, and each one moves the page
  $effect(() => {
    void [full, areaW, areaH];
    untrack(async () => {
      if (held === null) return;
      const page = held;
      await setZoom(full ? fits(page).page : zoomBefore);
      go(page);
    });
    const timer = setTimeout(() => (held = null), 800);
    return () => clearTimeout(timer);
  });
  function moved() {
    still = false;
    clearTimeout(stillTimer);
    stillTimer = window.setTimeout(() => (still = true), 2000);
  }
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
  function removePage(index: number) {
    finishTyping();
    const id = pages[index]?.id;
    if (!canEdit || !id || pages.length < 2) return;
    selected = null;
    commit(pages.filter((p) => p.id !== id));
    toast.show(`Page ${index + 1} removed. Ctrl+Z brings it back.`);
  }
  async function askPage() {
    if (!pages.length) return;
    asking = true;
    await tick();
    pageBox?.select();
  }
  function answerPage(e: SubmitEvent) {
    e.preventDefault();
    const n = parseInt(pageBox?.value ?? '', 10);
    asking = false;
    if (n) go(Math.min(pages.length, Math.max(1, n)) - 1);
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
    searchFrom = current;
    await tick();
    searchBox?.select();
    await readTexts();
  }
  // Goes to the first match from here on. The text of a long file takes a moment to read.
  $effect(() => {
    if (hit >= 0 || !matches.length) return;
    const next = matches.findIndex((m) => m.page >= searchFrom);
    if (next >= 0) untrack(() => goToHit(next));
    else if (!reading) untrack(() => goToHit(0));
  });
  function nextHit(by: number) {
    if (hit < 0) return;
    goToHit(hit + by);
    searchFrom = matches[hit]?.page ?? searchFrom;
  }
  async function readTexts() {
    reading = true;
    try { await readAll(); } finally { reading = false; }
  }
  async function readAll() {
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

  /** The file as it would be saved, with marks, form values and page order. */
  async function build(state: PageRef[], excerpt = false) {
    const sources = await Promise.all(docs.map(async (d) => ({
      password: d.password,
      bytes: d.proxy.annotationStorage.size ? await d.proxy.saveDocument() : d.bytes,
    })));
    const { buildPdf } = await import('./export');
    const font = async () => new Uint8Array(await invoke<ArrayBuffer>('unicode_font'));
    return buildPdf(sources, state, font, excerpt);
  }
  const write = (path: string, bytes: Uint8Array) => invoke('write_file', bytes, { headers: { path: encodeURIComponent(path) } });

  /** Runs a job that writes a new file beside this one, and says how it went. */
  async function saveNew(title: string, name: string, type: 'pdf' | 'png', make: () => Promise<Uint8Array>) {
    const dest = await pickSave({ title, defaultPath: `${folderOf(file.path)}\\${name}.${type}`, filters: [{ name: type.toUpperCase(), extensions: [type] }] });
    if (!dest) return;
    if ([file.path, saveTo].some((own) => own?.toLowerCase() === dest.toLowerCase())) return toast.show('Pick another name. This would replace the open file.', true);
    saving = true;
    try {
      await write(dest, await make());
      toast.show(`Saved ${nameOf(dest)}`);
    } catch (e) {
      toast.show(`Could not save. ${e instanceof Error ? e.message : e}`, true);
    } finally {
      saving = false;
    }
  }
  async function extract(index = current) {
    if (saving || !canEdit) return;
    finishTyping();
    const chosen = await chooser.ask(pages.length, index);
    if (!chosen) return;
    const run = chosen.every((p, i) => !i || p === chosen[i - 1] + 1);
    const name = chosen.length === 1 ? `page ${chosen[0] + 1}` : run ? `pages ${chosen[0] + 1}-${chosen.at(-1)! + 1}` : 'some pages';
    await saveNew('Save pages as a new PDF', `${stemOf(file.path)} ${name}`, 'pdf', () => build(chosen.map((i) => pages[i]), true));
  }
  async function savePicture(index: number) {
    if (saving || !canEdit) return;
    finishTyping();
    const page = pages[index];
    await saveNew('Save the page as a picture', `${stemOf(file.path)} page ${index + 1}`, 'png', async () => {
      const { drawPicture } = await import('./print');
      const copy = await openPdf(await build([page], true), async () => docs[0].password ?? null);
      try { return new Uint8Array(await (await drawPicture(copy.proxy, 1)).arrayBuffer()); } finally { copy.proxy.loadingTask.destroy(); }
    });
  }

  async function print() {
    if (printing || saving || !pages.length) return;
    if (docs.some((d) => !d.printable)) return toast.show('The owner of this PDF does not allow printing', true);
    finishTyping();
    printing = true;
    stopPrint = false;
    let copy: OpenPdf | undefined;
    try {
      const { drawSheets } = await import('./print');
      const count = pages.length;
      const changed = pages !== original || docs.some((d) => d.proxy.annotationStorage.size);
      copy = await openPdf(changed ? await build(pages) : docs[0].bytes, async () => docs[0].password ?? null);
      let told = performance.now();
      const sheets = await drawSheets(copy.proxy, (n) => {
        if (performance.now() - told < 600) return;
        told = performance.now();
        toast.show(`Getting page ${n} of ${count} ready to print. Esc stops.`);
      }, () => stopPrint);
      if (!sheets) return toast.show('Printing stopped');
      try { await printSheets(sheets, 'none'); } finally { sheets.forEach((url) => URL.revokeObjectURL(url)); }
    } catch (e) {
      toast.show(`Could not print. ${e instanceof Error ? e.message : e}`, true);
    } finally {
      copy?.proxy.loadingTask.destroy();
      printing = false;
    }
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
      const bytes = await build(state);
      await write(dest, bytes);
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
    if (!tab.active || e.defaultPrevented) return;
    const typing = (e.target as HTMLElement).matches?.('input, textarea, select');
    const k = e.key.toLowerCase();
    if (e.ctrlKey) {
      const run = { s: e.shiftKey ? () => extract() : save, f: openSearch, g: askPage, p: print, z: e.shiftKey ? redo : undo, y: redo, '+': () => setZoom(zoom * 1.2), '=': () => setZoom(zoom * 1.2), '-': () => setZoom(zoom / 1.2), '0': () => setZoom(1), pagedown: () => step(1), pageup: () => step(-1) }[k];
      if (!run || (typing && (k === 'z' || k === 'y'))) return;
      e.preventDefault();
      run();
    } else if (e.key === 'Escape') {
      if (printing) stopPrint = true;
      else if (searching) searching = false;
      else if (tool) tool = null;
      else if (full) leaveFull();
      else selected = null;
    } else if (e.key === 'F11') { e.preventDefault(); toggleFull(); }
    else if (typing) return;
    else if (k === 'w' && !e.altKey) fit();
    else if (k === 'd' && !e.altKey) night = !night;
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) removeSelected();
    else {
      const onButton = (e.target as HTMLElement).matches?.('button, a');
      if (full && !onButton) {
        // One page fills the screen, so these keys turn pages
        const turn = { ArrowRight: 1, ArrowLeft: -1, ' ': e.shiftKey ? -1 : 1 }[e.key];
        if (turn) { e.preventDefault(); return go(Math.min(pages.length - 1, Math.max(0, current + turn))); }
      }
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
    setZoom(zoom * zoomFactor(e), e.clientY - area!.getBoundingClientRect().top);
  }
  const onpinch = (factor: number, _x: number, y: number, box: DOMRect) => setZoom(zoom * factor, y - box.top);
</script>

<!-- A highlight may end anywhere, also outside the pages -->
<svelte:window {onkeydown} onpointermove={moved} onpointerup={() => { if (tool === 'highlight' && tab.active) setTimeout(highlightSelection); }} />
{#if !full}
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
  <button class="percent" aria-label="Fit width or page" title="Fit the width, then the whole page (W)" onclick={fit}>{Math.round(zoom * 100)}%</button>
  <button class="icon-btn" aria-label="Zoom in" title="Zoom in (Ctrl +)" onclick={() => setZoom(zoom * 1.2)}><Icon name="plus" /></button>
  <button class={['icon-btn', { on: night }]} aria-label="Dark pages" aria-pressed={night} title="Dark pages (D)" onclick={() => (night = !night)}><Icon name="moon" /></button>
  {#if asking}
    <form class="ask" onsubmit={answerPage}>
      <label>Page <input bind:this={pageBox} value={current + 1} inputmode="numeric" autocomplete="off" aria-label="Page number" onblur={() => (asking = false)}
        onkeydown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); asking = false; } }} /></label> of {pages.length}
    </form>
  {:else}
    <button class="count" title="Go to a page (Ctrl+G)" disabled={!pages.length} onclick={askPage}>Page {pages.length ? current + 1 : 0} of {pages.length}</button>
  {/if}
  <button class="icon-btn" aria-label="Full screen" title="Full screen (F11)" disabled={!pages.length} onclick={toggleFull}><Icon name="fullscreen" /></button>
  <button class="icon-btn" aria-label="Print" title="Print (Ctrl+P)" disabled={!pages.length || printing} onclick={print}><Icon name="print" /></button>
  <button class="save" disabled={!canEdit || saving} title="Save (Ctrl+S)" onclick={save}><Icon name="save" /><span>{saving ? 'Saving...' : 'Save'}</span></button>
</div>
{/if}

<div class={['body', { full, still: full && still }]}>
  {#if failure}
    <p class="failure">{failure}</p>
  {:else}
    <Rail {pages} {docs} {current} {canEdit} {outline} {starts} onpick={go} onmove={move} onmerge={merge} onrotate={rotate} onremove={removePage} onextract={extract} onpicture={savePicture} oncontents={openEntry} />
    <div class={['wrap', { night }]}>
      <div class={['area', { highlighting: tool === 'highlight' }]} bind:this={area} bind:clientWidth={areaW} bind:clientHeight={areaH} onscroll={(e) => (top = e.currentTarget.scrollTop)} {onwheel} {@attach pinch(onpinch)}
        role="presentation">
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

      {#if tool === 'edit'}
        <div class="options">Click a line to change its words</div>
      {:else if tool && tool !== 'sign'}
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
          <input bind:this={searchBox} bind:value={query} aria-label="Search in document" placeholder="Search" spellcheck="false" oninput={() => (hit = -1)}
            onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); nextHit(e.shiftKey ? -1 : 1); } }} />
          <output>{query.trim() ? (matches.length ? `${Math.max(1, hit + 1)} of ${matches.length}` : reading ? 'Searching...' : 'No matches') : ''}</output>
          <button class="step" aria-label="Previous match" disabled={!matches.length} onclick={() => nextHit(-1)}><Icon name="up" size={16} /></button>
          <button class="step" aria-label="Next match" disabled={!matches.length} onclick={() => nextHit(1)}><Icon name="down" size={16} /></button>
          <button class="step" aria-label="Close search" onclick={() => (searching = false)}><Icon name="close" size={16} /></button>
        </div>
      {/if}
    </div>
  {/if}
</div>

<Dialog bind:this={dialog} />
<PasswordDialog bind:this={password} />
<PagesDialog bind:this={chooser} />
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
  .count, .ask { height: 44px; padding: 0 12px; font-size: 13px; white-space: nowrap; }
  .count { border: 0; border-radius: 12px; background: transparent; }
  .count:hover:not(:disabled) { background: #efedf6; }
  .ask { display: flex; align-items: center; gap: 6px; }
  .ask input { width: 52px; height: 32px; padding: 0 6px; border: 1px solid var(--line-strong); border-radius: 9px; background: #fff; color: inherit; font: inherit; text-align: center; user-select: text; }
  .save { padding: 0 18px; background: #1b0f31; color: #fff; font-weight: 500; }
  .save:hover:not(:disabled) { background: #33205a; }
  /* Editing keeps its name longest, or it is not found */
  @container (max-width: 1260px) { .tool ~ .tool span { display: none; } }
  @container (max-width: 960px) { .tool span { display: none; } }
  @container (max-width: 860px) { .count, .save span, i { display: none; } }
  .body { flex: 1; min-height: 0; display: flex; }
  .full > :global(nav) { display: none; }
  .full .area { background: #17102a; scrollbar-width: none; }
  .still { cursor: none; }
  .failure { margin: auto; padding: 0 40px; text-align: center; }
  .wrap { flex: 1; min-width: 0; position: relative; }
  .area { position: absolute; inset: 0; overflow: auto; overflow-anchor: none; }
  .sheet { position: relative; }
  .night .area { background: #17102a; }
  /* Turning the hue back keeps colours close to what they were */
  .night .slot { filter: invert(0.9) hue-rotate(180deg); }
  .night .slot :global(.page) { box-shadow: none; } /* it would glow */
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
