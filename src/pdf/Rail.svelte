<script lang="ts">
  import Icon from '../lib/Icon.svelte';
  import Contents from './Contents.svelte';
  import type { OpenPdf } from './engine';
  import type { PageRef } from './marks';
  import type { Entry } from './outline';
  import Thumb from './Thumb.svelte';

  let { pages, docs, current, canEdit, outline, starts, onpick, onmove, onmerge, onrotate, onremove, onextract, onpicture, oncontents }: {
    pages: PageRef[]; docs: OpenPdf[]; current: number; canEdit: boolean;
    onpick: (index: number) => void; onmove: (id: string, to: number) => void; onmerge: (at: number) => void; onrotate: (index: number) => void;
    onremove: (index: number) => void; onextract: (index: number) => void; onpicture: (index: number) => void; outline: Entry[]; starts: (number | undefined)[]; oncontents: (entry: Entry) => void;
  } = $props();

  const STEP = 158;
  const TOP = 16;
  const MENU = 294; // height of the menu
  let list = $state<HTMLElement>();
  let scroll = $state(0);
  let height = $state(0);
  let drag = $state<{ id: string; y: number; to: number } | null>(null);
  let menu = $state<{ x: number; y: number; at: number } | null>(null);
  let menuBox = $state<HTMLElement>();
  let contents = $state(false);

  const first = $derived(Math.max(0, Math.floor((scroll - TOP) / STEP) - 1));
  const visible = $derived(pages.slice(first, first + Math.ceil(height / STEP) + 3));

  $effect(() => {
    const top = TOP + current * STEP;
    if (list && !drag && (top < list.scrollTop || top + STEP > list.scrollTop + list.clientHeight)) {
      list.scrollTo({ top: top - (list.clientHeight - STEP) / 2, behavior: 'smooth' });
    }
  });
  $effect(() => { if (menu) menuBox?.querySelector('button')?.focus(); });

  function onpointerdown(e: PointerEvent, page: PageRef, index: number) {
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    const startY = e.clientY;
    let timer = 0;
    el.setPointerCapture(e.pointerId);

    const track = (clientY: number) => {
      const box = list!.getBoundingClientRect();
      const y = clientY - box.top + list!.scrollTop;
      drag = { id: page.id, y, to: Math.min(pages.length, Math.max(0, Math.round((y - TOP) / STEP))) };
      // Holding near an end keeps scrolling
      clearInterval(timer);
      const push = clientY < box.top + 40 ? -12 : clientY > box.bottom - 40 ? 12 : 0;
      if (push) timer = window.setInterval(() => { list!.scrollTop += push; }, 16);
    };
    const move = (m: PointerEvent) => { if (!canEdit) return; if (drag || Math.abs(m.clientY - startY) > 6) track(m.clientY); };
    const end = (m: PointerEvent) => {
      clearInterval(timer);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      if (drag && m.type === 'pointerup') onmove(drag.id, drag.to);
      else if (!drag) onpick(index);
      drag = null;
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  function onkeydown(e: KeyboardEvent, page: PageRef, index: number) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onpick(index); }
    else if (!canEdit) return;
    else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); onmove(page.id, index - 1); }
    else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); onmove(page.id, index + 2); }
    else if (e.key === 'Delete') { e.preventDefault(); e.stopPropagation(); onremove(index); }
  }

  const open = (x: number, y: number, at: number) => canEdit && (menu = { x, y: Math.max(8, Math.min(y, innerHeight - MENU - 8)), at });
  function run(action: (at: number) => void) {
    const at = menu!.at;
    menu = null;
    action(at);
  }
</script>

<nav aria-label="Pages" class={{ wide: contents }}>
  {#if outline.length}
    <div class="views">
      <button aria-pressed={!contents} onclick={() => (contents = false)}>Pages</button>
      <button aria-pressed={contents} onclick={() => (contents = true)}>Contents</button>
    </div>
  {/if}
  {#if contents}<Contents entries={outline} {starts} {current} onpick={oncontents} />{:else}
  <div class="list" bind:this={list} bind:clientHeight={height} onscroll={(e) => (scroll = e.currentTarget.scrollTop)}>
    <div style:height="{TOP + pages.length * STEP}px">
      {#each visible as page, i (page.id)}
        <div role="button" tabindex={first + i === current ? 0 : -1} class={['item', { lifted: drag?.id === page.id }]} style:top="{TOP + (first + i) * STEP}px"
          aria-label="Page {first + i + 1}" aria-current={first + i === current}
          onpointerdown={(e) => onpointerdown(e, page, first + i)} onkeydown={(e) => onkeydown(e, page, first + i)}
          oncontextmenu={(e) => open(e.clientX, e.clientY, first + i)}>
          <span class="frame"><Thumb {page} doc={docs[page.source]} /></span>{first + i + 1}
        </div>
      {/each}
      {#if drag}<div class="line" style:top="{TOP + drag.to * STEP - 9}px"></div>{/if}
    </div>
  </div>
  <button class="more" disabled={!canEdit} aria-haspopup="menu" aria-expanded={menu !== null} onclick={(e) => { const b = e.currentTarget.getBoundingClientRect(); open(b.left + 8, b.top - MENU - 4, current); }}>
    <Icon name="more" />Pages
  </button>
  {/if}
</nav>

{#if menu}
  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <div class="shade" onclick={() => (menu = null)} oncontextmenu={() => (menu = null)}></div>
  <div class="menu" role="menu" tabindex="-1" bind:this={menuBox} style:left="{menu.x}px" style:top="{menu.y}px" onkeydown={(e) => {
      e.stopPropagation();
      if (e.key === 'Escape') menu = null;
      const all = [...menuBox!.querySelectorAll<HTMLElement>('button:not(:disabled)')];
      const at = all.indexOf(document.activeElement as HTMLElement);
      if (e.key === 'ArrowDown') all[(at + 1) % all.length].focus();
      if (e.key === 'ArrowUp') all[(at - 1 + all.length) % all.length].focus();
    }}>
    <button role="menuitem" onclick={() => run(onmerge)}><Icon name="plus" size={18} />Merge a PDF after page {menu.at + 1}</button>
    <button role="menuitem" onclick={() => run(onrotate)}><Icon name="rotate" size={18} />Rotate page {menu.at + 1}</button>
    <button role="menuitem" disabled={menu.at === 0} onclick={() => run((at) => onmove(pages[at].id, at - 1))}><Icon name="up" size={18} />Move up</button>
    <button role="menuitem" disabled={menu.at === pages.length - 1} onclick={() => run((at) => onmove(pages[at].id, at + 2))}><Icon name="down" size={18} />Move down</button>
    <button role="menuitem" disabled={pages.length === 1} onclick={() => run(onremove)}><Icon name="trash" size={18} />Remove page {menu.at + 1}</button>
    <button role="menuitem" onclick={() => run(onextract)}><Icon name="save" size={18} />Save pages as a new PDF...</button>
    <button role="menuitem" onclick={() => run(onpicture)}><Icon name="picture" size={18} />Save page {menu.at + 1} as a picture...</button>
  </div>
{/if}

<style>
  nav { width: 150px; flex: none; display: flex; flex-direction: column; background: #e1ddee; }
  nav.wide { width: 260px; }
  .views { flex: none; display: flex; gap: 2px; margin: 10px 8px 0; padding: 3px; border-radius: 12px; background: rgba(27, 15, 49, 0.08); }
  .views button { flex: 1; height: 32px; padding: 0; border: 0; border-radius: 9px; background: transparent; font-size: 12px; }
  .views button[aria-pressed='true'] { background: #fff; font-weight: 500; }
  .list { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; }
  .list > div { position: relative; }
  .item { position: absolute; left: 27px; width: 96px; display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 11px; cursor: pointer; touch-action: none; }
  .frame { width: 96px; height: 128px; display: grid; place-items: center; border: 3px solid transparent; border-radius: 4px; overflow: hidden; }
  .item:hover .frame { border-color: #b9b2d2; }
  .item[aria-current='true'] .frame { border-color: var(--accent); }
  .item:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; border-radius: 6px; }
  .lifted { opacity: 0.4; }
  .line { position: absolute; left: 14px; right: 14px; height: 4px; border-radius: 2px; background: var(--accent); pointer-events: none; }
  .more { height: 48px; flex: none; display: flex; align-items: center; justify-content: center; gap: 8px; border: 0; border-top: 1px solid var(--line); background: transparent; font-size: 13px; }
  .more:hover { background: rgba(27, 15, 49, 0.06); }
  .shade { position: fixed; inset: 0; z-index: 10; }
  .menu { position: fixed; z-index: 11; min-width: 230px; padding: 6px; border-radius: 14px; border: 1px solid var(--line); background: #fff; box-shadow: 0 18px 50px rgba(27, 15, 49, 0.22); outline: none; }
  .menu button { width: 100%; height: 40px; display: flex; align-items: center; gap: 10px; padding: 0 12px; border: 0; border-radius: 10px; background: transparent; text-align: left; font-size: 13px; }
  .menu button:hover:not(:disabled), .menu button:focus-visible { background: #efedf6; outline: none; }
</style>
