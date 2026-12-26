<script lang="ts" module>
  export interface Reading { icon: IconName; text: string; side: 'left' | 'middle' | 'right'; level?: number }
</script>

<script lang="ts">
  import Icon from '../lib/Icon.svelte';
  import type { IconName } from '../lib/icons';

  let { reading }: { reading: Reading } = $props();
</script>

<div class={['hud', 'glass', reading.side]} aria-hidden="true">
  <Icon name={reading.icon} size={22} />
  {#if reading.level !== undefined}<div class="rail"><div style:height="{Math.min(1, Math.max(0, reading.level)) * 100}%"></div></div>{/if}
  <b>{reading.text}</b>
</div>
<div class="sr" aria-live="polite">{reading.text}</div>

<style>
  .hud { position: absolute; top: 50%; translate: 0 -50%; display: flex; flex-direction: column; align-items: center; gap: 10px; min-width: 64px; padding: 14px 10px; border-radius: 20px; pointer-events: none; }
  .left { left: 24px; }
  .right { right: 24px; }
  .middle { left: 50%; translate: -50% -50%; padding: 16px 24px; }
  .rail { position: relative; width: 6px; height: 140px; border-radius: 3px; background: rgba(255, 255, 255, 0.22); overflow: hidden; }
  .rail div { position: absolute; inset: auto 0 0; background: var(--accent); }
  b { font-size: 13px; font-weight: 500; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
