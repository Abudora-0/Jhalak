<script lang="ts">
  import { onMount } from 'svelte';
  import { say } from './lib/dialog.svelte';
  import { guard } from './lib/guard';
  import { boot, close, setBars, type Doc } from './lib/native';
  import { viewer } from './lib/open';
  import Overlays from './lib/Overlays.svelte';
  import TopBar from './lib/TopBar.svelte';
  import Home from './views/Home.svelte';

  let doc = $state<Doc | null>(null);
  // Set when another app opened this window: Back then returns to that app
  let fromOutside = false;
  let folder = $state<string | null>(null);
  let home = $state<Home>();

  // Each viewer is its own chunk, so a file never loads another type's engine
  const viewers = {
    pdf: () => import('./views/Pdf.svelte'),
    word: () => import('./views/Word.svelte'),
    sheet: () => import('./views/Sheet.svelte'),
    slides: () => import('./views/Slides.svelte'),
    doc: () => import('./views/Legacy.svelte'),
    ppt: () => import('./views/Slides.svelte'),
    markdown: () => import('./views/Text.svelte'),
    text: () => import('./views/Text.svelte'),
    image: () => import('./views/Picture.svelte'),
    comic: () => import('./views/Comic.svelte'),
  };
  const view = $derived(doc && doc.kind !== 'video' && doc.kind !== 'other' ? viewers[doc.kind] : null);

  $effect(() => {
    const light = !!doc && doc.kind !== 'image' && doc.kind !== 'comic';
    document.documentElement.classList.toggle('light', light);
    setBars(light);
  });

  async function leave() {
    if (guard.leave && !(await guard.leave())) return;
    guard.leave = null;
    if (fromOutside) close();
    else doc = null;
  }

  /** The Android back button. False lets Android close the window. */
  function hardwareBack(): boolean {
    const open = document.querySelector('dialog[open], [data-closable]');
    if (open) {
      open.dispatchEvent(new Event('cancel', { cancelable: true }));
      return true;
    }
    if (!doc) return home?.up() ?? false;
    if (fromOutside && !guard.leave) return false;
    leave();
    return true;
  }

  onMount(() => {
    viewer.show = (next) => (doc = next);
    Object.assign(window, {
      jhalakBack: hardwareBack,
      jhalakOpen: (opened: Doc) => (doc = opened),
      jhalakResume: () => home?.refresh(),
      jhalakRemoved: ({ path, said }: { path: string; said: string }) => {
        say(said);
        if (viewer.removed?.(path)) return;
        // The open file is gone: back to where it was opened from
        if (!doc) home?.refresh();
        else if (fromOutside) close();
        else doc = null;
      },
    });
    const start = boot();
    if (start.doc) {
      fromOutside = true;
      doc = start.doc;
    }
    if (start.error) say(start.error, true);
  });
</script>

{#if doc}
  {#key doc.id}
    {#if view}
      {#await view() then { default: View }}
        <View {doc} onback={leave} />
      {:catch error}
        <TopBar name={doc.name} onback={leave} />
        <div class="stage"><div class="waiting">{error.message}</div></div>
      {/await}
    {:else}
      <TopBar name={doc.name} onback={leave} />
      <div class="stage"><div class="waiting"><h2>Cannot show this file</h2><p>Jhalak does not know this type.</p></div></div>
    {/if}
  {/key}
{:else}
  <Home bind:this={home} bind:folder onopen={(opened) => (doc = opened)} />
{/if}
<Overlays />
