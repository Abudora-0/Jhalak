<script lang="ts">
  import { columnName, type Sheet } from './table';

  let { sheet, all = false }: { sheet: Sheet; all?: boolean } = $props();
  const STEP = 300;
  let shown = $state(STEP);

  // Long sheets are drawn as they are scrolled, or all at once for searching
  const rows = $derived(sheet.rows.slice(0, all ? sheet.rows.length : shown));
  const widths = $derived.by(() => {
    const out: number[] = [];
    for (const row of sheet.rows.slice(0, 500)) row.forEach((cell, c) => (out[c] = Math.max(out[c] ?? 6, Math.min(48, (cell?.t.length ?? 0) + 2))));
    // A merged title may reach past the last column with data
    for (const [, c, , across] of sheet.merges) for (let x = c; x < Math.min(200, c + across); x++) out[x] ??= 6;
    return Array.from(out, (w) => w ?? 6);
  });
  const spans = $derived(new Map(sheet.merges.map(([r, c, down, across]) => [`${r},${c}`, { down, across }])));
  const covered = $derived.by(() => {
    const out = new Set<string>();
    for (const [r, c, down, across] of sheet.merges) {
      for (let y = 0; y < down && y < 5000; y++) for (let x = 0; x < across && x < 200; x++) if (x || y) out.add(`${r + y},${c + x}`);
    }
    return out;
  });

  function more(node: HTMLElement) {
    const seen = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) shown += STEP; }, { rootMargin: '600px' });
    seen.observe(node);
    return () => seen.disconnect();
  }
</script>

{#if !sheet.rows.length}
  <p class="note">This sheet is empty.</p>
{:else}
  <table style:width="{widths.reduce((sum, w) => sum + w, 6)}ch">
    <colgroup>
      <col style:width="6ch" />
      {#each widths as w, c (c)}<col style:width="{w}ch" />{/each}
    </colgroup>
    <thead>
      <tr><th></th>{#each widths as _, c (c)}<th>{columnName(c)}</th>{/each}</tr>
    </thead>
    <tbody>
      {#each rows as row, r (r)}
        <tr>
          <th>{r + 1}</th>
          {#each row as cell, c (c)}
            {#if !covered.has(`${r},${c}`)}
              <td class={{ num: cell?.n, bold: cell?.b }} rowspan={spans.get(`${r},${c}`)?.down} colspan={spans.get(`${r},${c}`)?.across} title={(cell?.t.length ?? 0) > 46 ? cell!.t : undefined}
                style:background-color={cell?.bg} style:color={cell?.fg ?? (cell?.bg ? '#111' : undefined)}>{cell?.t}</td>
            {/if}
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
  {#if rows.length < sheet.rows.length}
    {#key shown}<div {@attach more}></div>{/key}
  {:else if sheet.cut}
    <p class="note">Only the first 5,000 rows and 200 columns are shown. Open the file in another app to see the rest.</p>
  {/if}
{/if}

<style>
  table { table-layout: fixed; border-collapse: collapse; background: #fff; font-size: 13px; font-variant-numeric: tabular-nums; }
  th, td { height: 26px; padding: 2px 8px; border: 1px solid #dcd8ea; overflow: hidden; text-overflow: ellipsis; white-space: pre; }
  th { background: #f4f2fa; font-weight: 500; color: #5a5172; text-align: center; }
  thead th { position: sticky; top: 0; z-index: 1; box-shadow: 0 1px 0 #dcd8ea; }
  tbody th { position: sticky; left: 0; }
  .num { text-align: right; }
  .bold { font-weight: 700; }
  .note { margin: 16px; opacity: 0.75; }
</style>
