<script lang="ts" module>
  export interface Signature { paths?: number[][]; image?: string; color: string; ratio: number }
</script>

<script lang="ts">
  let { onuse }: { onuse: (s: Signature) => void } = $props();

  const W = 460;
  const H = 180;
  const inks = ['#2330b8', '#1b0f31'];
  let box: HTMLDialogElement;
  let way = $state<'draw' | 'image'>('draw');
  let strokes = $state<number[][]>([]);
  let image = $state<{ url: string; ratio: number } | null>(null);
  let color = $state(inks[0]);
  let error = $state('');
  let drawing = false;

  export function open() { strokes = []; image = null; error = ''; box.showModal(); }

  function point(e: PointerEvent): [number, number] {
    const b = (e.currentTarget as Element).getBoundingClientRect();
    return [((e.clientX - b.left) / b.width) * W, ((e.clientY - b.top) / b.height) * H];
  }
  function down(e: PointerEvent) {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drawing = true;
    strokes.push(point(e));
  }
  function move(e: PointerEvent) {
    if (!drawing) return;
    const last = strokes[strokes.length - 1];
    const [x, y] = point(e);
    if (Math.hypot(x - last[last.length - 2], y - last[last.length - 1]) > 1.5) last.push(x, y);
  }

  function choose(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const probe = new Image();
      probe.onload = () => {
        // Going through a canvas limits the size and turns any format into PNG
        const k = Math.min(1, 1200 / Math.max(probe.naturalWidth, probe.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(probe.naturalWidth * k));
        c.height = Math.max(1, Math.round(probe.naturalHeight * k));
        c.getContext('2d')!.drawImage(probe, 0, 0, c.width, c.height);
        image = { url: c.toDataURL('image/png'), ratio: c.width / c.height };
        error = '';
      };
      probe.onerror = () => (error = 'That picture could not be read.');
      probe.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  const ready = $derived(way === 'draw' ? strokes.some((s) => s.length > 2) : image !== null);
  function use() {
    if (way === 'image') onuse({ image: image!.url, ratio: image!.ratio, color });
    else {
      // Trim the empty space around the strokes and store them from 0 to 1
      const xs = strokes.flatMap((s) => s.filter((_, i) => i % 2 === 0));
      const ys = strokes.flatMap((s) => s.filter((_, i) => i % 2 === 1));
      const [l, t] = [Math.min(...xs), Math.min(...ys)];
      const w = Math.max(20, Math.max(...xs) - l);
      const h = Math.max(20, Math.max(...ys) - t);
      onuse({ color, ratio: w / h, paths: strokes.map((s) => s.map((v, i) => (i % 2 ? (v - t) / h : (v - l) / w))) });
    }
    box.close();
  }
</script>

<dialog bind:this={box} onkeydown={(e) => e.stopPropagation()}>
  <h2>Add a signature</h2>
  <div class="ways" role="tablist">
    <button role="tab" aria-selected={way === 'draw'} onclick={() => (way = 'draw')}>Draw</button>
    <button role="tab" aria-selected={way === 'image'} onclick={() => (way = 'image')}>Use an image</button>
  </div>
  {#if way === 'draw'}
    <svg class="pad" viewBox="0 0 {W} {H}" role="img" aria-label="Draw your signature here" onpointerdown={down} onpointermove={move} onpointerup={() => (drawing = false)} onpointercancel={() => (drawing = false)}>
      <path d="M30 140H430" class="base" />
      {#each strokes as s, i (i)}<polyline points={s.length === 2 ? `${s} ${s}` : s.join(' ')} stroke={color} />{/each}
    </svg>
    <div class="row">
      {#each inks as c (c)}<button class="ink" aria-label={c === inks[0] ? 'Blue ink' : 'Black ink'} aria-pressed={c === color} style:--c={c} onclick={() => (color = c)}></button>{/each}
      <button class="clear" disabled={!strokes.length} onclick={() => (strokes = [])}>Clear</button>
    </div>
  {:else}
    <label class="pad pick">
      <input type="file" accept="image/png,image/jpeg,image/webp" onchange={choose} />
      {#if image}<img src={image.url} alt="Your signature" />{:else}<span>Choose a PNG or JPG</span><small>A PNG with a clear background looks best.</small>{/if}
    </label>
    {#if error}<p class="error">{error}</p>{/if}
  {/if}
  <div class="end">
    <button class="line" onclick={() => box.close()}>Cancel</button>
    <button class="main" disabled={!ready} onclick={use}>Place on page</button>
  </div>
</dialog>

<style>
  dialog { width: 508px; max-width: calc(100vw - 32px); padding: 24px; border: 1px solid var(--line); border-radius: 20px; background: #fff; color: var(--text); box-shadow: 0 30px 70px rgba(27, 15, 49, 0.3); }
  dialog::backdrop { background: rgba(27, 15, 49, 0.45); }
  h2 { margin: 0 0 14px; font: 24px/1.25 Gloock, serif; }
  .ways { display: inline-flex; padding: 4px; gap: 4px; margin-bottom: 12px; border-radius: 14px; background: #efedf6; }
  .ways button { height: 36px; padding: 0 16px; border: 0; border-radius: 10px; background: transparent; }
  .ways button[aria-selected='true'] { background: var(--accent); color: #fff; }
  .pad { display: block; width: 100%; aspect-ratio: 460 / 180; border-radius: 14px; background: #f7f5fc; border: 1px solid var(--line); touch-action: none; cursor: crosshair; }
  .base { stroke: #c9c5d8; stroke-width: 1.5; }
  polyline { fill: none; stroke-width: 3.5; stroke-linecap: round; stroke-linejoin: round; }
  .pick { display: grid; place-content: center; justify-items: center; cursor: pointer; border-style: dashed; overflow: hidden; }
  .pick:hover, .pick:focus-within { border-color: var(--accent); }
  .pick input { position: absolute; opacity: 0; pointer-events: none; }
  .pick img { max-width: 400px; max-height: 150px; }
  small { opacity: 0.65; }
  .row, .end { display: flex; align-items: center; gap: 8px; margin-top: 12px; }
  .ink { width: 32px; height: 32px; border-radius: 50%; border: 3px solid #fff; background: var(--c); outline: 2px solid transparent; }
  .ink[aria-pressed='true'] { outline-color: var(--accent); }
  .clear { margin-left: auto; height: 36px; padding: 0 14px; border: 0; border-radius: 10px; background: transparent; }
  .clear:hover:not(:disabled) { background: #efedf6; }
  .end { justify-content: flex-end; margin-top: 18px; }
  .end button { height: 44px; padding: 0 18px; border-radius: 12px; font-weight: 500; }
  .line { border: 1px solid var(--line-strong); background: transparent; }
  .main { border: 0; background: var(--accent); color: #fff; }
  .error { margin: 8px 0 0; color: #b3204a; }
</style>
