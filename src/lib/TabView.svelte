<script lang="ts">
  import { untrack } from 'svelte';
  import { opened } from './library';
  import { provideTab, type Tab } from './tabs.svelte';

  let { tab }: { tab: Tab } = $props();
  const handle = provideTab(untrack(() => () => tab));

  async function replace(path: string) {
    await handle.replace(path);
    opened(path, tab.file.kind);
  }
</script>

<!-- A tab in the background keeps its size, so it keeps its place on the page -->
<div class={['view', { off: !handle.active }]} inert={!handle.active}>
  <!-- Each view is its own chunk, so a file never loads another type's engine -->
  {#if tab.file.kind === 'video'}
    {#await import('../video/Video.svelte') then { default: View }}<View file={tab.file} />{/await}
  {:else if tab.file.kind === 'image'}
    {#await import('../image/ImageView.svelte') then { default: View }}<View file={tab.file} />{/await}
  {:else if tab.file.kind === 'comic'}
    {#await import('../comic/Reader.svelte') then { default: View }}<View file={tab.file} />{/await}
  {:else if tab.file.kind === 'document'}
    {#await import('../doc/DocumentView.svelte') then { default: View }}<View file={tab.file} />{/await}
  {:else if tab.file.kind === 'pdf'}
    {#await import('../pdf/PdfView.svelte') then { default: View }}
      {#key tab.version}<View file={tab.file} onswitch={replace} />{/key}
    {/await}
  {/if}
</div>

<style>
  .view { position: absolute; inset: 0; display: flex; flex-direction: column; }
  .off { visibility: hidden; }
</style>
