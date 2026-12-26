<script lang="ts">
  import { onMount } from 'svelte';
  import type { WorkBook } from 'xlsx';
  import { textFinder } from '../lib/find';
  import { bytesOf, type Doc } from '../lib/native';
  import { pinch } from '../lib/pinch';
  import TopBar from '../lib/TopBar.svelte';
  import { grid, readWorkbook, type Cell } from '../lib/workbook';

  let { doc, onback }: { doc: Doc; onback: () => void } = $props();

  const STEP = 500;

  let book = $state.raw<WorkBook | null>(null);
  let failure = $state('');
  let name = $state('');
  let limit = $state(STEP);
  let zoom = $state(1);
  let picked = $state.raw<Cell | null>(null);
  let box = $state<HTMLElement>();
  // Looks through the rows of the sheet on screen
  const finder = textFinder(() => box?.querySelector('tbody') ?? undefined);

  // Hidden sheets stay hidden
  const names = $derived(book ? book.SheetNames.filter((_, i) => !book!.Workbook?.Sheets?.[i]?.Hidden) : []);
  const view = $derived(book && name ? grid(book.Sheets[name], limit) : null);
  const formula = $derived(picked && book ? book.Sheets[name][picked.address]?.f : undefined);

  function show(sheet: string) {
    name = sheet;
    limit = STEP;
    picked = null;
    box?.scrollTo(0, 0);
    finder.clear();
  }

  onMount(() => {
    (async () => {
      book = readWorkbook(await bytesOf(doc), doc.name);
      name = names[0] ?? book.SheetNames[0];
    })().catch((e) => (failure = `This spreadsheet could not be opened. ${e.message}`));
  });

  function pickCell(e: Event) {
    const td = (e.target as Element).closest('td');
    if (!td || !view) return;
    picked = view.rows.flatMap((r) => r.cells).find((c) => c.address === td.dataset.a) ?? null;
  }
</script>

<TopBar name={doc.name} {onback} shared={doc.id} finder={view?.rows.length ? finder : undefined} />
{#if view?.cut}<div class="notice">Only the first 100 columns are shown.</div>{/if}
<div class="stage">
  {#if failure}
    <div class="waiting">{failure}</div>
  {:else if !view}
    <div class="waiting">Opening…</div>
  {:else if !view.rows.length}
    <div class="waiting">This sheet is empty.</div>
  {/if}
  <div class="scroller" bind:this={box} {@attach pinch({ get: () => zoom, set: (z) => { zoom = z; }, min: 0.5, max: 3 })}>
    <div class="content" style:zoom>
      {#if view?.rows.length}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
        <table onclick={pickCell} style:width="{44 + view.columns.reduce((sum, c) => sum + c.width, 0)}px">
          <colgroup>
            <col style:width="44px" />
            {#each view.columns as c (c.index)}<col style:width="{c.width}px" />{/each}
          </colgroup>
          <thead>
            <tr>
              <th class="corner"></th>
              {#each view.columns as c (c.index)}<th>{c.name}</th>{/each}
            </tr>
          </thead>
          <tbody>
            {#each view.rows as row (row.index)}
              <tr>
                <th>{row.index + 1}</th>
                {#each row.cells as cell (cell.address)}
                  <td
                    data-a={cell.address}
                    dir="auto"
                    rowspan={cell.rows}
                    colspan={cell.cols}
                    class={{ number: cell.number, picked: picked?.address === cell.address }}>{cell.text}</td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
        {#if view.total > limit}
          <button class="btn more" onclick={() => (limit += STEP)}>Show more rows ({view.total - limit} left)</button>
        {/if}
      {/if}
    </div>
  </div>
</div>

{#if picked && (picked.text || formula)}
  <div class="value">
    <strong>{picked.address}</strong>
    <span dir="auto">{picked.text}</span>
    {#if formula}<code>={formula}</code>{/if}
  </div>
{/if}
{#if names.length > 1}
  <nav>
    {#each names as sheet (sheet)}
      <button class={{ on: sheet === name }} onclick={() => show(sheet)}>{sheet}</button>
    {/each}
  </nav>
{/if}

<style>
  .content { width: max-content; min-width: 100%; padding-bottom: 24px; }
  table { table-layout: fixed; border-collapse: separate; border-spacing: 0; background: #fff; font-size: 13px; user-select: text; }
  th, td { border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); padding: 3px 6px; height: 28px; overflow: hidden; }
  td { white-space: pre-wrap; overflow-wrap: anywhere; vertical-align: bottom; }
  th { background: var(--chip); font-weight: 500; font-size: 12px; color: var(--muted); position: sticky; left: 0; z-index: 1; user-select: none; }
  thead th { top: 0; left: auto; z-index: 2; }
  thead th.corner { left: 0; z-index: 3; }
  .number { text-align: right; font-variant-numeric: tabular-nums; }
  .picked { outline: 2px solid var(--accent); outline-offset: -2px; }
  .more { display: block; margin: 12px; position: sticky; left: 12px; }
  .value { flex: none; display: flex; gap: 10px; align-items: baseline; max-height: 30vh; overflow: auto; padding: 8px 14px; background: var(--panel); border-top: 1px solid var(--line); user-select: text; overflow-wrap: anywhere; }
  .value code { color: var(--muted); font-size: 12px; margin-left: auto; }
  nav { flex: none; display: flex; gap: 4px; overflow-x: auto; padding: 6px 8px; background: var(--titlebar); border-top: 1px solid var(--line); }
  nav button { flex: none; min-height: 40px; padding: 0 14px; border: 0; border-radius: 12px; background: transparent; }
  nav button.on { background: var(--accent); color: var(--on-accent); }
</style>
