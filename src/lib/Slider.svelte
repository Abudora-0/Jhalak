<script lang="ts">
  let { label, value = $bindable(), min = -100, max = 100, reset = 0, oninput }: {
    label: string; value: number; min?: number; max?: number; reset?: number; oninput?: () => void;
  } = $props();
  const fill = $derived(((value - min) / (max - min)) * 100);
</script>

<label>
  <span>{label}<output>{value > 0 && min < 0 ? '+' : ''}{value}</output></span>
  <input type="range" {min} {max} bind:value {oninput} ondblclick={() => (value = reset)} style:--fill="{fill}%" />
</label>

<style>
  label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
  span { display: flex; justify-content: space-between; }
  output { opacity: 0.6; font-variant-numeric: tabular-nums; }
  input { appearance: none; width: 100%; height: 28px; margin: 0; background: transparent; cursor: pointer; }
  input::-webkit-slider-runnable-track {
    height: 8px;
    border-radius: 4px;
    background: linear-gradient(to right, var(--accent) var(--fill), var(--chip) var(--fill));
  }
  input::-webkit-slider-thumb {
    appearance: none;
    width: 16px;
    height: 16px;
    margin-top: -4px;
    border-radius: 50%;
    background: var(--accent);
    box-shadow: 0 0 0 3px var(--panel);
  }
  input:hover::-webkit-slider-thumb { filter: brightness(1.12); }
</style>
