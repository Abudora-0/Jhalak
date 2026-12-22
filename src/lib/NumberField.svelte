<script lang="ts">
  import Icon from './Icon.svelte';
  let { label, value, min = 1, max = 20000, onchange }: {
    label: string; value: number; min?: number; max?: number; onchange: (v: number) => void;
  } = $props();

  function set(v: number) {
    if (Number.isFinite(v)) onchange(Math.min(max, Math.max(min, Math.round(v))));
  }
</script>

<div class="field">
  <input aria-label={label} type="number" {min} {max} {value} onchange={(e) => { set(e.currentTarget.valueAsNumber); e.currentTarget.value = String(value); }} />
  <div>
    <button type="button" tabindex="-1" aria-label="Increase {label}" onclick={() => set(value + 1)}><Icon name="up" size={12} /></button>
    <button type="button" tabindex="-1" aria-label="Decrease {label}" onclick={() => set(value - 1)}><Icon name="down" size={12} /></button>
  </div>
</div>

<style>
  .field { flex: 1; min-width: 0; height: 44px; display: flex; border-radius: 12px; background: var(--chip); overflow: hidden; }
  .field:focus-within { outline: 3px solid var(--focus); outline-offset: 2px; }
  input {
    appearance: textfield; width: 100%; min-width: 0; border: 0; padding: 0 0 0 12px; outline: none !important;
    background: transparent; color: inherit; font: inherit; user-select: text;
  }
  input::-webkit-inner-spin-button { appearance: none; display: none; }
  .field div { display: grid; }
  button { width: 26px; border: 0; padding: 0; background: transparent; display: grid; place-items: center; }
  button:hover { background: var(--accent); color: var(--on-accent); }
</style>
