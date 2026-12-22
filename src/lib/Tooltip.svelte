<script lang="ts">
  // Takes over every `title` in the window, because the native tooltip cannot be themed
  let tip = $state<{ text: string; x: number; y: number; above: boolean } | null>(null);
  let timer = 0;
  let owner: Element | null = null;

  function onpointerover(e: PointerEvent) {
    const el = (e.target as Element).closest?.('[title], [data-tip]') as HTMLElement | null;
    if (el === owner) return;
    hide();
    if (!el) return;
    if (el.title) {
      el.dataset.tip = el.title;
      el.removeAttribute('title');
    }
    owner = el;
    timer = window.setTimeout(() => {
      if (!el.isConnected || !el.dataset.tip) return;
      const b = el.getBoundingClientRect();
      const above = b.bottom + 40 > innerHeight;
      tip = { text: el.dataset.tip, x: Math.min(innerWidth - 70, Math.max(70, b.left + b.width / 2)), y: above ? b.top - 8 : b.bottom + 8, above };
    }, 500);
  }
  function hide() {
    clearTimeout(timer);
    tip = null;
    owner = null;
  }
</script>

<svelte:document {onpointerover} onpointerdown={hide} onkeydown={hide} onpointerleave={hide} />
{#if tip}<div role="tooltip" class={{ above: tip.above }} style:left="{tip.x}px" style:top="{tip.y}px">{tip.text}</div>{/if}

<style>
  div {
    position: fixed; z-index: 50; transform: translateX(-50%); max-width: 320px; padding: 5px 10px; border-radius: 8px; pointer-events: none;
    background: #1b0f31; color: #fff; border: 1px solid rgba(255, 255, 255, 0.16); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .above { transform: translate(-50%, -100%); }
</style>
