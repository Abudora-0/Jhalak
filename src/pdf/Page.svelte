<script lang="ts">
  import type { PageViewport, PDFPageProxy, RenderTask } from 'pdfjs-dist';
  import { onDestroy, untrack } from 'svelte';
  import { pdfjs, type OpenPdf } from './engine';
  import { ASCENT, bounds, LINE, moved, place, STROKE, textLines, type Mark, type PageRef, type Sign, type Text } from './marks';
  import { colours, lineAt } from './line';
  import type { Piece } from './search';

  export type Tool = 'highlight' | 'edit' | 'text' | 'draw' | 'sign' | null;

  let { page, doc, scale, tool, pen, stamp, selected, hits, current, linkService, onadd, onchange, onselect }: {
    page: PageRef; doc: OpenPdf; scale: number; tool: Tool;
    pen: { draw: string; text: string; width: number; size: number };
    stamp: Pick<Sign, 'paths' | 'image' | 'color'> & { ratio: number } | null;
    selected: string | null;
    hits: Piece[][]; current: number; linkService: object;
    onadd: (mark: Mark) => void;
    onchange: (id: string, mark: Mark | null) => void;
    onselect: (id: string | null) => void;
  } = $props();

  let root: HTMLElement;
  let canvas: HTMLCanvasElement;
  let textHost: HTMLElement;
  let formHost: HTMLElement;
  let proxy = $state.raw<PDFPageProxy>();
  let textDivs = $state.raw<HTMLElement[]>([]);
  let stroke = $state<number[] | null>(null);
  let editing = $state<Text | null>(null);
  let live = $state<Mark | null>(null); // the mark being dragged, before it is committed
  let failed = $state(false);
  let task: RenderTask | undefined;
  let run = 0;
  let wasEditing = false;
  let typed = ''; // the printed line being rewritten

  const view = $derived<PageViewport | null>(proxy ? proxy.getViewport({ scale, rotation: (proxy.rotate + page.turn) % 360 }) : null);
  const angle = $derived(view?.rotation ?? 0);
  const shown = $derived(page.marks.map((m) => (live?.id === m.id ? live : m)).filter((m) => m.id !== editing?.id));

  $effect(() => {
    const { source, index } = page;
    void source;
    doc.proxy.getPage(index + 1).then((p) => (proxy = p), () => (failed = true));
  });

  let drawn = false;
  // While a zoom is still changing, the picture is stretched. It is drawn sharp once it rests.
  $effect(() => {
    if (!view || !proxy) return;
    const [v, p] = [view, proxy];
    if (drawn) task?.cancel();
    const timer = setTimeout(() => draw(p, v), untrack(() => (drawn ? 120 : 0)));
    return () => clearTimeout(timer);
  });

  async function draw(p: PDFPageProxy, v: PageViewport) {
    const mine = ++run;
    task?.cancel();
    // Very large pages at high zoom would exceed the canvas limit, so they lose some sharpness instead
    const ratio = Math.min(devicePixelRatio, Math.sqrt(24e6 / (v.width * v.height)));
    const next = document.createElement('canvas');
    next.width = Math.floor(v.width * ratio);
    next.height = Math.floor(v.height * ratio);
    try {
      task = p.render({
        canvas: next, viewport: v, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
        annotationMode: doc.locked ? pdfjs.AnnotationMode.ENABLE : pdfjs.AnnotationMode.ENABLE_FORMS, annotationStorage: doc.proxy.annotationStorage,
      } as Parameters<PDFPageProxy['render']>[0]);
      await task.promise;
    } catch (e) {
      if (!(e instanceof pdfjs.RenderingCancelledException)) failed = true;
      return;
    }
    if (mine !== run) return;
    canvas.replaceWith(next);
    canvas = next;
    drawn = true;

    textHost.replaceChildren();
    const text = new pdfjs.TextLayer({ textContentSource: p.streamTextContent(), container: textHost, viewport: v });
    await text.render().catch(() => {});
    if (mine !== run) return;
    textDivs = text.textDivs as HTMLElement[];

    formHost.replaceChildren();
    const annotations = await p.getAnnotations({ intent: 'display' });
    if (mine !== run || !annotations.length) return;
    const plain = v.clone({ dontFlip: true });
    const forms = new pdfjs.AnnotationLayer({
      div: formHost, page: p, viewport: plain, linkService, annotationStorage: doc.proxy.annotationStorage,
    } as unknown as ConstructorParameters<typeof pdfjs.AnnotationLayer>[0]);
    await forms.render({ annotations, renderForms: !doc.locked, enableAnnotationEditing: false } as unknown as Parameters<typeof forms.render>[0]);
  }
  onDestroy(() => { run++; task?.cancel(); });

  function toPage(e: { clientX: number; clientY: number }): [number, number] {
    const b = root.getBoundingClientRect();
    return view!.convertToPdfPoint(e.clientX - b.left, e.clientY - b.top) as [number, number];
  }
  /** Quads for boxes given in screen pixels. Used by the highlighter. */
  export function quads(boxes: { left: number; top: number; right: number; bottom: number }[]): number[][] {
    return boxes.map((b) => [[b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom]]
      .flatMap(([x, y]) => toPage({ clientX: x, clientY: y })));
  }

  const hitBoxes = $derived.by(() => {
    if (!textDivs.length || !hits.length) return [];
    const origin = root.getBoundingClientRect();
    return hits.flatMap((pieces, n) => pieces.flatMap(({ item, from, to }) => {
      const node = textDivs[item]?.firstChild;
      if (!node || node.nodeType !== Node.TEXT_NODE) return [];
      const range = document.createRange();
      range.setStart(node, Math.min(from, node.textContent!.length));
      range.setEnd(node, Math.min(to, node.textContent!.length));
      return [...range.getClientRects()].map((r) => ({ n, x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height }));
    }));
  });

  const id = () => crypto.randomUUID();

  function onpointerdown(e: PointerEvent) {
    if (e.button !== 0 || !view) return;
    if (tool === 'draw') {
      e.preventDefault();
      root.setPointerCapture(e.pointerId);
      stroke = toPage(e);
    } else if (tool === 'text' || tool === 'edit') {
      // The first click outside a text box only finishes it
      wasEditing = editing !== null;
    } else if (tool === 'sign' && stamp) {
      e.preventDefault();
      const [x, y] = toPage(e);
      const { ratio, ...ink } = stamp;
      const w = 150;
      const mark: Sign = { id: id(), type: 'sign', x, y, angle, w, h: w / ratio, ...ink };
      [mark.x, mark.y] = place(mark, -w / 2, -mark.h / 2);
      onadd(mark);
      onselect(mark.id);
    } else if (!tool) onselect(null);
  }
  /** Puts an editable copy of a printed line over it. */
  function rewrite(span: HTMLElement) {
    const line = lineAt(span, textDivs);
    if (!line) return;
    const { left, top, right, bottom } = line;
    const height = bottom - top;
    const origin = root.getBoundingClientRect();
    const dots = canvas.width / origin.width;
    const pixels = canvas.getContext('2d')!.getImageData((left - origin.left) * dots, (top - origin.top) * dots, Math.max(1, (right - left) * dots), Math.max(1, height * dots));
    const { paper, ink } = colours(pixels.data);
    const pad = height * 0.08;
    const [quad] = quads([{ left: left - 1, top: top - pad, right: right + 1, bottom: bottom + pad }]);
    // The text layer's box starts a little below where typed text does
    const [x, y] = toPage({ clientX: left, clientY: top - height * 0.13 });
    typed = line.text;
    editing = { id: id(), type: 'text', x, y, angle, text: line.text, size: Math.round((height / scale) * 10) / 10, color: ink, cover: { quad, color: paper } };
  }
  function onclick(e: MouseEvent) {
    if (tool === 'edit') {
      const span = e.target as HTMLElement;
      if (!wasEditing && !editing && view && textDivs.includes(span)) rewrite(span);
      return;
    }
    if (tool !== 'text' || wasEditing || editing || !view) return;
    const [x, y] = toPage(e);
    const mark: Text = { id: id(), type: 'text', x, y, angle, text: '', size: pen.size, color: pen.text };
    [mark.x, mark.y] = place(mark, 0, (-mark.size * LINE) / 2);
    editing = mark;
  }
  function onpointermove(e: PointerEvent) {
    if (!stroke) return;
    const p = toPage(e);
    const far = Math.hypot(p[0] - stroke[stroke.length - 2], p[1] - stroke[stroke.length - 1]) * scale;
    if (far > 1.5) stroke = [...stroke, ...p];
  }
  function endStroke() {
    if (stroke) onadd({ id: id(), type: 'ink', paths: [stroke], width: pen.width, color: pen.draw });
    stroke = null;
  }

  function grab(e: PointerEvent, mark: Mark, resize = false) {
    if (tool || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onselect(mark.id);
    if (mark.type === 'highlight') return;
    const from = toPage(e);
    const el = e.currentTarget as Element;
    el.setPointerCapture(e.pointerId);
    const onmove = (m: Event) => {
      const [x, y] = toPage(m as PointerEvent);
      if (resize && mark.type === 'sign') {
        const a = (mark.angle * Math.PI) / 180;
        const w = Math.max(24, (x - mark.x) * Math.cos(a) + (y - mark.y) * Math.sin(a));
        live = { ...mark, w, h: (w * mark.h) / mark.w };
      } else live = moved(mark, x - from[0], y - from[1]);
    };
    const end = () => {
      el.removeEventListener('pointermove', onmove);
      if (live) onchange(mark.id, live);
      live = null;
    };
    el.addEventListener('pointermove', onmove);
    el.addEventListener('pointerup', end, { once: true });
  }

  function finishText() {
    if (!editing) return;
    const done = { ...editing, text: editing.text.replace(/\s+$/, '') };
    const old = page.marks.some((m) => m.id === done.id);
    editing = null;
    // A line that was emptied stays covered. One that was left as it was is not touched.
    if (old) onchange(done.id, done.text || done.cover ? done : null);
    else if (done.cover ? done.text !== typed : done.text) onadd(done);
  }

  const measure = document.createElement('canvas').getContext('2d')!;
  function textWidth(m: Text) {
    measure.font = `${m.size}px Helvetica, Arial, 'Segoe UI', sans-serif`;
    return Math.max(8, ...textLines(m).map((l) => measure.measureText(l).width));
  }
  const points = (flat: number[]) => {
    const list = flat.map((v, i) => (i % 2 ? `${v} ` : `${v},`)).join('');
    return flat.length === 2 ? list + list : list;
  };
  /** Axes of a placed box, so its content can be drawn with y going down. */
  const axes = (m: Text | Sign) => {
    const a = (m.angle * Math.PI) / 180;
    return `matrix(${Math.cos(a)} ${Math.sin(a)} ${Math.sin(a)} ${-Math.cos(a)} ${m.x} ${m.y})`;
  };
  const frame = (m: Mark) => {
    const [l, b, r, t] = bounds(m, m.type === 'text' ? textWidth(m) : 0);
    return { x: l - 2, y: b - 2, width: r - l + 4, height: t - b + 4 };
  };
  const editAt = $derived.by(() => {
    if (!editing || !view) return '';
    const [x, y] = view.convertToViewportPoint(editing.x, editing.y);
    return `left:${x}px;top:${y}px;font-size:${editing.size * scale}px;color:${editing.color};transform:rotate(${angle - editing.angle}deg)`;
  });
</script>

{#snippet cover(m: Text, { quad: q, color }: NonNullable<Text['cover']>)}
  <path class="cover" d="M{q[0]} {q[1]}L{q[2]} {q[3]}L{q[6]} {q[7]}L{q[4]} {q[5]}Z" fill={color} role="presentation"
    onpointerdown={(e) => { if (!tool) { e.stopPropagation(); onselect(m.id); } }} />
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div bind:this={root} class={['page', tool ?? 'none', { busy: tool !== null }]} style:--total-scale-factor={scale} style:--scale-round-x="1px" style:--scale-round-y="1px"
  {onclick} {onpointerdown} {onpointermove} onpointerup={endStroke} onpointercancel={endStroke}>
  <canvas bind:this={canvas}></canvas>
  {#if failed}<p>This page could not be drawn.</p>{/if}
  {#if view}
    <svg class="under"><g transform="matrix({view.transform.join(' ')})">
      {#each shown as m (m.id)}
        {#if m.type === 'highlight'}
          {#each m.quads as q, i (i)}<path d="M{q[0]} {q[1]}L{q[2]} {q[3]}L{q[6]} {q[7]}L{q[4]} {q[5]}Z" fill={m.color} role="presentation" onpointerdown={(e) => grab(e, m)} />{/each}
        {/if}
      {/each}
    </g></svg>
  {/if}
  {#each hitBoxes as b, i (i)}<div class={['hit', { now: b.n === current }]} style="left:{b.x}px;top:{b.y}px;width:{b.w}px;height:{b.h}px"></div>{/each}
  <div class="textLayer" bind:this={textHost}></div>
  <div class="annotationLayer" bind:this={formHost}></div>
  {#if view}
    <svg class="over"><g transform="matrix({view.transform.join(' ')})">
      {#each [...shown, ...(editing ? [editing] : [])] as m (m.id)}
        {#if m.type === 'text' && m.cover}
          {@render cover(m, m.cover)}
        {/if}
      {/each}
      {#each shown as m (m.id)}
        {#if m.type === 'ink'}
          <g class="mark" role="presentation" onpointerdown={(e) => grab(e, m)}>
            {#each m.paths as p, i (i)}<polyline points={points(p)} stroke={m.color} stroke-width={m.width} /><polyline class="reach" points={points(p)} stroke-width={m.width + 10} />{/each}
          </g>
        {:else if m.type === 'text'}
          <g class="mark" transform={axes(m)} role="presentation" onpointerdown={(e) => grab(e, m)} ondblclick={() => { if (!tool) editing = { ...m }; }}
            onclick={(e) => { if (tool === 'edit') { e.stopPropagation(); if (!wasEditing && !editing) editing = { ...m }; } }}>
            <rect class="reach" width={textWidth(m)} height={textLines(m).length * m.size * LINE} />
            {#each textLines(m) as line, i (i)}<text y={m.size * (ASCENT + i * LINE)} font-size={m.size} fill={m.color}>{line}</text>{/each}
          </g>
        {:else if m.type === 'sign'}
          <g class="mark" transform={axes(m)} role="presentation" onpointerdown={(e) => grab(e, m)}>
            <rect class="reach" width={m.w} height={m.h} />
            {#if m.image}<image href={m.image} width={m.w} height={m.h} preserveAspectRatio="none" />
            {:else}{#each m.paths ?? [] as p, i (i)}<polyline points={points(p.map((v, j) => v * (j % 2 ? m.h : m.w)))} stroke={m.color} stroke-width={m.w * STROKE} />{/each}{/if}
          </g>
        {/if}
        {#if m.id === selected && !tool}
          <rect class="frame" {...frame(m)} />
          {#if m.type === 'sign'}
            <circle class="corner" cx={place(m, m.w, m.h)[0]} cy={place(m, m.w, m.h)[1]} r={7 / scale} role="presentation" onpointerdown={(e) => grab(e, m, true)} />
          {/if}
        {/if}
      {/each}
      {#if stroke}<polyline points={points(stroke)} stroke={pen.draw} stroke-width={pen.width} />{/if}
    </g></svg>
  {/if}
  {#if editing}
    <textarea {@attach (el) => el.focus()} aria-label="Text on the page" spellcheck="false" style={editAt} bind:value={editing.text} onblur={finishText} dir="auto"
      onpointerdown={(e) => e.stopPropagation()} onclick={(e) => e.stopPropagation()} onkeydown={(e) => { e.stopPropagation(); if (e.key === 'Escape') finishText(); }}></textarea>
  {/if}
</div>

<style>
  .page { position: absolute; inset: 0; background: #fff; box-shadow: 0 6px 30px rgba(27, 15, 49, 0.14); isolation: isolate; }
  .page > :global(canvas) { position: absolute; inset: 0; width: 100%; height: 100%; }
  p { position: absolute; inset: 40% 0 auto; text-align: center; color: #1b0f31; opacity: 0.7; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
  .under { mix-blend-mode: multiply; }
  polyline { fill: none; stroke-linecap: round; stroke-linejoin: round; }
  text { font-family: Helvetica, Arial, 'Segoe UI', sans-serif; white-space: pre; }
  .none .mark, .none .under path { pointer-events: all; cursor: move; }
  .none .cover, .edit .mark { pointer-events: all; cursor: pointer; }
  .edit :global(.textLayer span) { cursor: text; }
  .edit :global(.textLayer span:hover) { outline: 1.5px dashed #5b3fd1; }
  .none .under path { cursor: pointer; }
  .reach { fill: transparent; stroke: transparent; }
  polyline.reach { fill: none; }
  .frame { fill: none; stroke: #5b3fd1; stroke-width: 1.5; stroke-dasharray: 5 4; vector-effect: non-scaling-stroke; }
  .corner { fill: #fff; stroke: #5b3fd1; stroke-width: 2; vector-effect: non-scaling-stroke; pointer-events: all; cursor: nwse-resize; }
  .draw, .draw :global(.textLayer span) { cursor: crosshair; touch-action: none; }
  .text, .text :global(.textLayer span) { cursor: text; }
  .sign, .sign :global(.textLayer span) { cursor: copy; }
  .draw :global(.textLayer), .text :global(.textLayer), .sign :global(.textLayer) { pointer-events: none; }
  .hit { position: absolute; background: rgba(255, 190, 80, 0.45); border-radius: 2px; pointer-events: none; }
  .hit.now { background: rgba(255, 140, 0, 0.6); outline: 2px solid #e07b00; }
  textarea {
    position: absolute; z-index: 3; min-width: 3em; padding: 0; border: 0; resize: none; background: rgba(255, 255, 255, 0.85);
    font-family: Helvetica, Arial, 'Segoe UI', sans-serif; line-height: 1.25; field-sizing: content; white-space: pre; overflow: hidden;
    outline: 1.5px dashed #5b3fd1; outline-offset: 3px; user-select: text; transform-origin: 0 0;
  }
</style>
