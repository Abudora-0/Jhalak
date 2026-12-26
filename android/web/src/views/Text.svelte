<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { ask, say } from '../lib/dialog.svelte';
  import { makeEditor, openSearchPanel, redo, undo } from '../lib/editor';
  import { textFinder } from '../lib/find';
  import { readableSize } from '../lib/format';
  import { guard } from '../lib/guard';
  import Icon from '../lib/Icon.svelte';
  import { bytesOf, save, type Doc, type Saved } from '../lib/native';
  import { pinch } from '../lib/pinch';
  import { remember, resume } from '../lib/place';
  import { decode, encode, type Decoded } from '../lib/text';
  import TopBar from '../lib/TopBar.svelte';
  import './markdown.css';

  let { doc, onback }: { doc: Doc; onback: () => void } = $props();

  const LARGEST = 15 * 1024 * 1024;
  const markdown = untrack(() => doc.kind === 'markdown');

  let current = $state.raw(untrack(() => doc));
  let source = $state.raw<Decoded | null>(null);
  let failure = $state('');
  let preview = $state(markdown);
  let editing = $state(false);
  let dirty = $state(false);
  let wrap = $state(localStorage.getItem('wrap') !== 'off');
  let zoom = $state(1);
  let host = $state<HTMLElement>();
  let article = $state<HTMLElement>();
  let editor: ReturnType<typeof makeEditor> | undefined;
  let clean = '';
  const finder = textFinder(() => article);

  const text = () => editor?.view.state.doc.toString() ?? source!.text.replaceAll('\r\n', '\n');

  onMount(() => {
    (async () => {
      if (doc.size > LARGEST) throw new Error(`This file is too large to show as text (${readableSize(doc.size)}).`);
      const read = decode(await bytesOf(doc));
      clean = read.text.replaceAll('\r\n', '\n');
      source = read;
    })().catch((e) => (failure = e.message));
    return () => {
      editor?.view.destroy();
      guard.leave = null;
    };
  });

  // The editor is only built once the source is looked at
  $effect(() => {
    if (!source || !host || editor) return;
    editor = makeEditor(host, source.text, current.name, () => (dirty = editor!.view.state.doc.toString() !== clean));
    editor.wrap(untrack(() => wrap));
    if (!markdown) {
      remember(doc)(editor.view.scrollDOM);
      resume(doc, editor.view.scrollDOM);
    }
  });

  $effect(() => {
    if (!preview || !source || !article) return;
    const target = article;
    import('../lib/markdown').then(({ render }) => {
      target.replaceChildren(render(untrack(text), doc.id));
      resume(doc, target.parentElement!);
    });
  });

  $effect(() => {
    guard.leave = dirty ? discard : null;
  });

  function startEditing() {
    if (!source?.editable) return say('This file is not UTF-8 text, so it can only be read.');
    preview = false;
    editing = true;
    // The editor may not be there yet
    queueMicrotask(() => {
      editor?.edit(true);
      editor?.view.focus();
    });
  }

  /** Writes the text where the user says. False when nothing was written. */
  async function store(): Promise<boolean> {
    const where = current.path
      ? await ask({
          title: 'Save changes',
          body: current.name,
          choices: [
            { label: 'Overwrite', value: 'over' },
            { label: 'Save a copy', value: 'copy', look: 'main' },
          ],
        })
      : 'copy';
    if (!where) return false;
    const written = text();
    let result: Saved = save(current.id, encode(written, source!), where === 'over');
    // Without a path Android asks where the copy goes
    if (result.pending) {
      result = await new Promise<Saved>((resolve) => Object.assign(window, { jhalakSaved: resolve }));
    }
    if (result.error) say(result.error, true);
    if (!result.saved) return false;
    if (result.doc) current = result.doc;
    clean = written;
    dirty = text() !== clean;
    say(result.doc ? `Saved ${result.doc.name}` : 'Copy saved');
    return true;
  }

  async function discard(): Promise<boolean> {
    const what = await ask({
      title: 'Unsaved changes',
      body: `Save your changes to ${current.name}?`,
      choices: [
        { label: 'Discard', value: 'discard', look: 'danger' },
        { label: 'Save', value: 'save', look: 'main' },
      ],
    });
    if (what === 'discard') return true;
    return what === 'save' && (await store());
  }

  function toggleWrap() {
    wrap = !wrap;
    localStorage.setItem('wrap', wrap ? 'on' : 'off');
    editor?.wrap(wrap);
  }
</script>

<TopBar name={current.name} detail={editing ? (dirty ? 'Edited' : 'Editing') : source && !source.editable ? 'Read only' : ''} {onback} finder={preview && source ? finder : undefined} shared={editing || (markdown && !preview) ? undefined : current.id}>
  {#if source}
    {#if editing && !preview}
      <button class="icon-btn" aria-label="Undo" onclick={() => editor && undo(editor.view)}><Icon name="undo" /></button>
      <button class="icon-btn" aria-label="Redo" onclick={() => editor && redo(editor.view)}><Icon name="redo" /></button>
    {/if}
    {#if !preview}
      <button class="icon-btn" aria-label="Find" onclick={() => editor && openSearchPanel(editor.view)}><Icon name="search" /></button>
      {#if !editing}
        <button class={['icon-btn', { on: wrap }]} aria-label="Wrap lines" aria-pressed={wrap} onclick={toggleWrap}><Icon name="wrap" /></button>
      {/if}
    {/if}
    {#if markdown}
      <button class="icon-btn" aria-label={preview ? 'Show source' : 'Show preview'} onclick={() => (preview = !preview)}>
        <Icon name={preview ? 'code' : 'eye'} />
      </button>
    {/if}
    {#if editing}
      <button class="icon-btn on" aria-label="Save" disabled={!dirty} onclick={store}><Icon name="save" /></button>
    {:else if source.editable}
      <button class="icon-btn" aria-label="Edit" onclick={startEditing}><Icon name="edit" /></button>
    {/if}
  {/if}
</TopBar>

<div class="stage">
  {#if failure}
    <div class="waiting">{failure}</div>
  {:else if !source}
    <div class="waiting">Opening…</div>
  {:else}
    {#if preview}
      <div class="scroller" {@attach remember(doc)} {@attach pinch({ get: () => zoom, set: (z) => { zoom = z; }, min: 0.8, max: 3 })}>
        <!-- Links inside the file scroll to their heading -->
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
        <article
          class="markdown"
          bind:this={article}
          style:zoom
          onclick={(e) => {
            const href = (e.target as Element).closest('a')?.getAttribute('href');
            if (!href?.startsWith('#')) return;
            e.preventDefault();
            article?.querySelector(`[id="${CSS.escape(decodeURIComponent(href.slice(1)))}"]`)?.scrollIntoView();
          }}
        ></article>
      </div>
    {/if}
    <div
      class={['code', { hidden: preview }]}
      style:--code-size="{13 * zoom}px"
      {@attach pinch({ get: () => zoom, set: (z) => { zoom = z; editor?.view.requestMeasure(); }, min: 0.7, max: 2.5 })}
    >
      <div class="host" bind:this={host}></div>
    </div>
  {/if}
</div>

<style>
  .code, .host { position: absolute; inset: 0; overflow: hidden; }
  .hidden { visibility: hidden; }
  .host :global(.cm-editor) { height: 100%; background: #fff; color: var(--text); font-size: var(--code-size); user-select: text; }
  .host :global(.cm-editor.cm-focused) { outline: none; }
  .host :global(.cm-scroller) { font-family: monospace; touch-action: pan-x pan-y; }
  .host :global(.cm-gutters) { background: var(--bg); color: var(--muted); border-right: 1px solid var(--line); }
  .host :global(.cm-panels) { background: var(--panel); color: var(--text); font-family: 'Readex Pro Variable', sans-serif; }
  .host :global(.cm-panel.cm-search) { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 44px 8px 8px; }
  .host :global(.cm-panel.cm-search br) { display: none; }
  .host :global(.cm-panel.cm-search label) { display: inline-flex; align-items: center; font-size: 12px; }
  .host :global(.cm-panel .cm-textfield) { min-height: 38px; margin: 0; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: 10px; font-size: 14px; width: auto; flex: 1 1 160px; }
  .host :global(.cm-panel .cm-button) { min-height: 36px; margin: 0; padding: 0 12px; background: transparent; border: 1px solid var(--line-strong); border-radius: 10px; font-size: 13px; }
  .host :global(.cm-panel button[name='close']) { top: 8px; right: 8px; width: 34px; height: 34px; font-size: 22px; }
</style>
