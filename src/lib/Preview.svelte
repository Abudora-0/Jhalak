<script lang="ts" module>
  import { invoke } from '@tauri-apps/api/core';

  // The library refreshes whenever its window gets the focus
  const read = new Map<string, Promise<string[][] | null>>();
  function peek(path: string) {
    let rows = read.get(path);
    if (!rows) {
      rows = invoke<string[][] | null>('peek', { path }).catch(() => null);
      read.set(path, rows);
    }
    return rows;
  }
</script>

<script lang="ts">
  import { isPaper } from '../doc/types';

  let { path }: { path: string } = $props();
</script>

{#await peek(path) then rows}
  {#if rows}
    <span class={['sheet', { paper: isPaper(path), table: rows.some((r) => r.length > 1) }]} aria-hidden="true">
      {#each rows as row, i (i)}
        <span class="row">{#each row as cell, j (j)}<span>{cell}</span>{/each}</span>
      {/each}
    </span>
  {/if}
{/await}

<style>
  .sheet { position: absolute; inset: 0; display: flex; flex-direction: column; padding: 10px; overflow: hidden; background: #17102a; color: #d9d2f5; font: 8px/1.5 Consolas, monospace; text-align: left; }
  .paper { background: #fff; color: #1b0f31; font-family: inherit; }
  .row { display: flex; flex: none; min-height: 1.5em; white-space: pre; }
  .row > span { overflow: hidden; }
  .paper:not(.table) .row:first-child { font-size: 10px; font-weight: 600; }
  .table { padding: 0; }
  .table .row > span { flex: 1; min-width: 0; padding: 1px 4px; border: 0 solid #e1ddee; border-width: 0 1px 1px 0; white-space: nowrap; text-overflow: ellipsis; }
  .table .row:first-child { background: #efedf6; font-weight: 600; }
</style>
