// A PowerPoint slide as positioned HTML, following ECMA-376. Close to the original, not exact:
// no animations or effects, charts are left out. All text goes in as text, never as markup.
import JSZip from 'jszip';

const EMU = 9525; // per CSS pixel
const PT = 4 / 3;

const kids = (el: Element | null | undefined, name?: string) => (el ? [...el.children].filter((c) => !name || c.localName === name) : []);
const kid = (el: Element | null | undefined, ...path: string[]) => path.reduce<Element | undefined>((e, name) => kids(e, name)[0], el ?? undefined);
const num = (el: Element | undefined, attr: string, fallback = 0) => (el?.hasAttribute(attr) ? Number(el.getAttribute(attr)) : fallback);
const rid = (el: Element | undefined, name: string) => (el ? [...el.attributes].find((a) => a.localName === name && a.name.includes(':'))?.value : undefined);

interface Rel { type: string; target: string }
interface Part { path: string; root: Element; rels: Map<string, Rel> }
interface Theme { colors: Record<string, string>; major: string; minor: string }
interface Context {
  theme: Theme;
  map: Record<string, string>;
  zip: JSZip;
  urls: string[];
  /** The placeholder color of a style reference. */
  ph?: string;
}
export interface Box { x: number; y: number; w: number; h: number; rot: number; flipH: boolean; flipV: boolean }
type Place = (box: Box) => Box;

async function part(zip: JSZip, path: string): Promise<Part | null> {
  const text = await zip.file(path)?.async('string');
  if (!text) return null;
  const rels = new Map<string, Rel>();
  const folder = path.slice(0, path.lastIndexOf('/') + 1);
  const relText = await zip.file(`${folder}_rels/${path.slice(folder.length)}.rels`)?.async('string');
  if (relText) {
    for (const r of new DOMParser().parseFromString(relText, 'application/xml').documentElement.children) {
      const target = r.getAttribute('Target')!;
      const resolved = target.startsWith('/') ? target.slice(1) : new URL(target, `z:/${folder}`).pathname.slice(1);
      rels.set(r.getAttribute('Id')!, { type: r.getAttribute('Type')!.split('/').pop()!, target: resolved });
    }
  }
  return { path, root: new DOMParser().parseFromString(text, 'application/xml').documentElement, rels };
}

const related = (from: Part, type: string) => [...from.rels.values()].find((r) => r.type === type)?.target;

// Colors

const presets: Record<string, string> = { black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00', gray: '808080' };

function toHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function fromHsl(h: number, s: number, l: number) {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    t = (t + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)];
}

/** The color named by any of the color children of `el`. */
function color(el: Element | undefined, ctx: Context): string | undefined {
  const c = kids(el).find((e) => e.localName.endsWith('Clr'));
  if (!c) return;
  const value = c.getAttribute('val') ?? '';
  let hex: string | undefined;
  if (c.localName === 'srgbClr') hex = value;
  else if (c.localName === 'sysClr') hex = c.getAttribute('lastClr') ?? '000000';
  else if (c.localName === 'prstClr') hex = presets[value] ?? '808080';
  else if (c.localName === 'schemeClr') hex = value === 'phClr' ? ctx.ph : ctx.theme.colors[ctx.map[value] ?? value];
  if (!hex) return;
  let rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  let alpha = 1;
  for (const change of c.children) {
    const v = num(change, 'val') / 100000;
    if (change.localName === 'alpha') alpha = v;
    else if (change.localName === 'tint') rgb = rgb.map((x) => x * v + (1 - v));
    else if (change.localName === 'shade') rgb = rgb.map((x) => x * v);
    else if (change.localName === 'lumMod' || change.localName === 'lumOff') {
      const [h, s, l] = toHsl(rgb[0], rgb[1], rgb[2]);
      rgb = fromHsl(h, s, Math.min(1, Math.max(0, change.localName === 'lumMod' ? l * v : l + v)));
    }
  }
  const [r, g, b] = rgb.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

async function image(from: Part, id: string | undefined, ctx: Context): Promise<string | undefined> {
  const target = id ? from.rels.get(id)?.target : undefined;
  const ext = target?.split('.').pop()!.toLowerCase() ?? '';
  const types: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp' };
  const file = target && types[ext] ? ctx.zip.file(target) : null;
  if (!file) return;
  const url = URL.createObjectURL(new Blob([await file.async('arraybuffer')], { type: types[ext] }));
  ctx.urls.push(url);
  return url;
}

/** CSS for the fill of `props`. Undefined when it says nothing, "none" when it says no fill. */
async function fill(props: Element | undefined, from: Part, ctx: Context): Promise<string | undefined> {
  for (const f of kids(props)) {
    if (f.localName === 'noFill') return 'none';
    if (f.localName === 'solidFill') return color(f, ctx);
    if (f.localName === 'gradFill') {
      const stops = kids(kid(f, 'gsLst'), 'gs')
        .map((gs) => ({ at: num(gs, 'pos') / 1000, color: color(gs, ctx) ?? 'transparent' }))
        .sort((a, b) => a.at - b.at);
      const angle = num(kid(f, 'lin'), 'ang', 5400000) / 60000 + 90;
      return `linear-gradient(${angle}deg, ${stops.map((s) => `${s.color} ${s.at}%`).join(', ')})`;
    }
    if (f.localName === 'blipFill') {
      const url = await image(from, rid(kid(f, 'blip'), 'embed'), ctx);
      return url ? `url("${url}") center / 100% 100% no-repeat` : 'none';
    }
  }
}

// Geometry

export const shapes: Record<string, string> = {
  triangle: '50% 0, 100% 100%, 0 100%',
  rtTriangle: '0 0, 100% 100%, 0 100%',
  diamond: '50% 0, 100% 50%, 50% 100%, 0 50%',
  parallelogram: '25% 0, 100% 0, 75% 100%, 0 100%',
  trapezoid: '25% 0, 75% 0, 100% 100%, 0 100%',
  pentagon: '50% 0, 100% 38%, 82% 100%, 18% 100%, 0 38%',
  hexagon: '25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%',
  chevron: '0 0, 75% 0, 100% 50%, 75% 100%, 0 100%, 25% 50%',
  homePlate: '0 0, 75% 0, 100% 50%, 75% 100%, 0 100%',
  octagon: '30% 0, 70% 0, 100% 30%, 100% 70%, 70% 100%, 30% 100%, 0 70%, 0 30%',
  plus: '25% 0, 75% 0, 75% 25%, 100% 25%, 100% 75%, 75% 75%, 75% 100%, 25% 100%, 25% 75%, 0 75%, 0 25%, 25% 25%',
  rightArrow: '0 25%, 60% 25%, 60% 0, 100% 50%, 60% 100%, 60% 75%, 0 75%',
  leftArrow: '100% 25%, 40% 25%, 40% 0, 0 50%, 40% 100%, 40% 75%, 100% 75%',
  downArrow: '25% 0, 75% 0, 75% 60%, 100% 60%, 50% 100%, 0 60%, 25% 60%',
  upArrow: '25% 100%, 75% 100%, 75% 40%, 100% 40%, 50% 0, 0 40%, 25% 40%',
  star5: '50% 0, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%',
};

export const svg = (name: string) => document.createElementNS('http://www.w3.org/2000/svg', name);

/** Lines and freeform shapes. */
function drawn(box: Box, geometry: Element | undefined, stroke: string, width: number, paint: string): SVGElement {
  const out = svg('svg');
  out.setAttribute('width', String(Math.max(box.w, 1)));
  out.setAttribute('height', String(Math.max(box.h, 1)));
  out.style.cssText = 'position:absolute;inset:0;overflow:visible';
  const paths = geometry?.localName === 'custGeom' ? kids(kid(geometry, 'pathLst'), 'path') : [];
  const draw = (d: string) => {
    const p = svg('path');
    p.setAttribute('d', d);
    p.setAttribute('fill', paint);
    p.setAttribute('stroke', stroke);
    p.setAttribute('stroke-width', String(width));
    p.setAttribute('vector-effect', 'non-scaling-stroke');
    out.append(p);
  };
  if (!paths.length) draw(`M0 0L${box.w} ${box.h}`);
  for (const path of paths) {
    const sx = box.w / (num(path, 'w') || box.w * EMU);
    const sy = box.h / (num(path, 'h') || box.h * EMU);
    const point = (pt: Element) => `${Number(pt.getAttribute('x')) * sx || 0} ${Number(pt.getAttribute('y')) * sy || 0}`;
    const letters: Record<string, string> = { moveTo: 'M', lnTo: 'L', cubicBezTo: 'C', quadBezTo: 'Q', close: 'Z' };
    draw(kids(path).map((step) => (letters[step.localName] ? letters[step.localName] + kids(step, 'pt').map(point).join(' ') : '')).join(''));
  }
  return out;
}

/** The edge of one of the `shapes`. */
export function outline(box: Box, points: string, stroke: string, width: number): SVGElement {
  const out = svg('svg');
  out.setAttribute('viewBox', '0 0 100 100');
  out.setAttribute('preserveAspectRatio', 'none');
  out.style.cssText = `position:absolute;left:0;top:0;width:${box.w}px;height:${box.h}px;overflow:visible`;
  out.style.transform = flip(box);
  const polygon = svg('polygon');
  polygon.setAttribute('points', points.replaceAll('%', ''));
  polygon.setAttribute('fill', 'none');
  polygon.setAttribute('stroke', stroke);
  polygon.setAttribute('stroke-width', String(width));
  polygon.setAttribute('vector-effect', 'non-scaling-stroke');
  out.append(polygon);
  return out;
}

function boxOf(xfrm: Element | undefined): Box | null {
  const off = kid(xfrm, 'off');
  const ext = kid(xfrm, 'ext');
  if (!off || !ext) return null;
  return {
    x: num(off, 'x') / EMU,
    y: num(off, 'y') / EMU,
    w: num(ext, 'cx') / EMU,
    h: num(ext, 'cy') / EMU,
    rot: num(xfrm, 'rot') / 60000,
    flipH: xfrm?.getAttribute('flipH') === '1',
    flipV: xfrm?.getAttribute('flipV') === '1',
  };
}

export function frame(box: Box): HTMLDivElement {
  const el = document.createElement('div');
  el.style.cssText = `position:absolute;left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px`;
  if (box.rot) el.style.transform = `rotate(${box.rot}deg)`;
  return el;
}

export const flip = (box: Box) => (box.flipH || box.flipV ? `scale(${box.flipH ? -1 : 1}, ${box.flipV ? -1 : 1})` : '');

// Text

const levels = (style: Element | undefined, level: number) => kid(style, `lvl${level + 1}pPr`) ?? kid(style, 'defPPr');

/** The paragraph settings that apply, most specific first. */
function chain(paragraph: Element, styles: (Element | undefined)[]): Element[] {
  const own = kid(paragraph, 'pPr');
  const level = num(own, 'lvl');
  return [own, ...styles.map((s) => levels(s, level))].filter((e): e is Element => !!e);
}

const first = <T>(list: Element[], read: (e: Element) => T | undefined | null): T | undefined => {
  for (const e of list) {
    const value = read(e);
    if (value !== undefined && value !== null) return value;
  }
};

function typeface(name: string | undefined, ctx: Context) {
  const real = !name ? ctx.theme.minor : name.startsWith('+mj') ? ctx.theme.major : name.startsWith('+mn') ? ctx.theme.minor : name;
  return `"${real.replace(/["\\]/g, '')}", Calibri, sans-serif`;
}

function textBody(body: Element, styles: (Element | undefined)[], bodyProps: (Element | undefined)[], ctx: Context, fallback?: string): HTMLElement {
  const setting = (name: string) => first(bodyProps.filter((e): e is Element => !!e), (e) => e.getAttribute(name));
  const inset = (name: string, standard: number) => Number(setting(name) ?? standard) / EMU;
  const out = document.createElement('div');
  const anchor = setting('anchor');
  out.style.cssText = `position:absolute;inset:0;display:flex;flex-direction:column;justify-content:${anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start'};padding:${inset('tIns', 45720)}px ${inset('rIns', 91440)}px ${inset('bIns', 45720)}px ${inset('lIns', 91440)}px`;
  if (setting('vert') === 'vert270') out.style.writingMode = 'sideways-lr';
  else if (setting('vert') === 'vert') out.style.writingMode = 'vertical-rl';
  const fit = first(bodyProps.filter((e): e is Element => !!e), (e) => kid(e, 'normAutofit'));
  const shrink = num(fit, 'fontScale', 100000) / 100000;
  const tighter = 1 - num(fit, 'lnSpcReduction') / 100000;

  const counters: number[] = [];
  for (const paragraph of kids(body, 'p')) {
    const own = chain(paragraph, styles);
    // The last style is the master's: a shape style (fallback) comes before its color
    const general = levels(styles.at(-1), num(kid(paragraph, 'pPr'), 'lvl'));
    const level = num(kid(paragraph, 'pPr'), 'lvl');
    const runProps = (run?: Element) =>
      [run, ...own.map((p) => kid(p, 'defRPr'))].filter((e): e is Element => !!e);
    const style = (el: HTMLElement, run: Element[]) => {
      const size = first(run, (r) => r.getAttribute('sz'));
      el.style.fontSize = `${(Number(size ?? 1800) / 100) * PT * shrink}px`;
      el.style.fontFamily = typeface(first(run, (r) => kid(r, 'latin')?.getAttribute('typeface')), ctx);
      const coloring = fallback ? run.filter((r) => r.parentElement !== general) : run;
      el.style.color = first(coloring, (r) => color(kid(r, 'solidFill'), ctx)) ?? fallback ?? color(schemeText(), ctx) ?? '#000';
      if (first(run, (r) => r.getAttribute('b')) === '1') el.style.fontWeight = '700';
      if (first(run, (r) => r.getAttribute('i')) === '1') el.style.fontStyle = 'italic';
      const underline = first(run, (r) => r.getAttribute('u'));
      const strike = first(run, (r) => r.getAttribute('strike'));
      el.style.textDecoration = [underline && underline !== 'none' ? 'underline' : '', strike && strike !== 'noStrike' ? 'line-through' : ''].join(' ').trim();
      const baseline = Number(first(run, (r) => r.getAttribute('baseline')) ?? 0);
      if (baseline) {
        el.style.verticalAlign = baseline > 0 ? 'super' : 'sub';
        el.style.fontSize = `calc(${el.style.fontSize} * 0.66)`;
      }
    };

    const p = document.createElement('div');
    const align = first(own, (e) => e.getAttribute('algn'));
    p.style.textAlign = align === 'ctr' ? 'center' : align === 'r' ? 'right' : align === 'just' ? 'justify' : 'left';
    if (first(own, (e) => e.getAttribute('rtl')) === '1') p.dir = 'rtl';
    const margin = Number(first(own, (e) => e.getAttribute('marL')) ?? 0) / EMU;
    const indent = Number(first(own, (e) => e.getAttribute('indent')) ?? 0) / EMU;
    p.style.marginInlineStart = `${margin}px`;
    p.style.textIndent = `${indent}px`;
    p.style.whiteSpace = 'pre-wrap';
    const spacing = (name: string) => {
      const s = first(own, (e) => kid(e, name));
      const points = kid(s, 'spcPts');
      return { px: points ? (num(points, 'val') / 100) * PT : 0, share: num(kid(s, 'spcPct'), 'val') / 100000 };
    };
    p.style.lineHeight = String((spacing('lnSpc').share || 1) * 1.2 * tighter);
    p.style.marginTop = `${spacing('spcBef').px}px`;
    p.style.marginBottom = `${spacing('spcAft').px}px`;

    for (const child of kids(paragraph)) {
      if (child.localName === 'br') p.append(document.createElement('br'));
      if (child.localName !== 'r' && child.localName !== 'fld') continue;
      const span = document.createElement('span');
      span.textContent = kid(child, 't')?.textContent ?? '';
      style(span, runProps(kid(child, 'rPr')));
      p.append(span);
    }
    const blank = !p.textContent;
    const size = runProps(kid(paragraph, 'r', 'rPr') ?? kid(paragraph, 'endParaRPr'));
    style(p, size);
    if (blank) p.append(document.createElement('br'));

    const bullet = first(own, (e) => kids(e).find((c) => c.localName === 'buNone' || c.localName === 'buChar' || c.localName === 'buAutoNum'));
    counters.length = level + 1;
    if (bullet && bullet.localName !== 'buNone' && !blank) {
      const mark = document.createElement('span');
      if (bullet.localName === 'buChar') mark.textContent = bullet.getAttribute('char') ?? '•';
      else {
        counters[level] = (counters[level] ?? num(bullet, 'startAt', 1) - 1) + 1;
        const kind = bullet.getAttribute('type') ?? '';
        const n = counters[level];
        const label = kind.startsWith('alphaLc') ? String.fromCharCode(96 + n) : kind.startsWith('alphaUc') ? String.fromCharCode(64 + n) : String(n);
        mark.textContent = label + (kind.endsWith('ParenR') ? ')' : '.');
      }
      mark.style.cssText = `display:inline-block;min-width:${indent < 0 ? -indent : 14}px;text-indent:0;margin-right:${indent < 0 ? 0 : 6}px`;
      const bulletColor = first(own, (e) => color(kid(e, 'buClr'), ctx));
      if (bulletColor) mark.style.color = bulletColor;
      p.prepend(mark);
    } else counters.length = level;
    out.append(p);
  }
  return out;
}

/** The theme's text color, for runs that name none. */
function schemeText(): Element {
  const doc = new DOMParser().parseFromString('<x><schemeClr val="tx1"/></x>', 'application/xml');
  return doc.documentElement;
}

// Shapes

interface Layers {
  slide: Part;
  layout: Part | null;
  master: Part | null;
}

const tree = (p: Part | null) => kid(p?.root, 'cSld', 'spTree');
const placeholder = (shape: Element) => kid(shape.children[0], 'nvPr', 'ph');

/** The placeholder of a layout or master that a shape inherits from. */
function inherited(from: Part | null, ph: Element): Element | undefined {
  const all = kids(tree(from), 'sp').filter(placeholder);
  const index = ph.getAttribute('idx');
  const family = (type: string | null) => (type === 'ctrTitle' ? 'title' : !type || type === 'obj' || type === 'subTitle' ? 'body' : type);
  return (
    (index ? all.find((s) => placeholder(s)!.getAttribute('idx') === index) : undefined) ??
    all.find((s) => family(placeholder(s)!.getAttribute('type')) === family(ph.getAttribute('type')))
  );
}

async function shape(node: Element, from: Part, layers: Layers, ctx: Context, place: Place): Promise<Element | null> {
  const ph = placeholder(node);
  const fromLayout = ph && from === layers.slide ? inherited(layers.layout, ph) : undefined;
  const fromMaster = ph && from !== layers.master ? inherited(layers.master, fromLayout ? placeholder(fromLayout)! : ph) : undefined;
  const sources = [node, fromLayout, fromMaster].filter((e): e is Element => !!e);
  const prop = <T>(read: (e: Element) => T | undefined | null) => first(sources, read);

  const xfrm = prop((s) => kid(s, 'spPr', 'xfrm') ?? kid(s, 'grpSpPr', 'xfrm') ?? kid(s, 'xfrm'));
  const own = boxOf(xfrm);
  if (!own) return null;
  const box = place(own);
  const el = frame(box);

  const style = kid(node, 'style');
  const reference = (name: string) => {
    const ref = kid(style, name);
    return num(ref, 'idx') > 0 || name === 'fontRef' ? color(ref, ctx) : undefined;
  };
  let paint: string | undefined;
  for (const s of sources) {
    paint = await fill(kid(s, 'spPr'), from, ctx);
    if (paint) break;
  }
  paint ??= reference('fillRef');
  const line = prop((s) => kid(s, 'spPr', 'ln'));
  const lineColor = kid(line, 'noFill') ? undefined : (color(kid(line, 'solidFill'), ctx) ?? reference('lnRef'));
  const lineWidth = lineColor ? Math.max(1, num(line, 'w', 9525) / EMU) : 0;

  const geometry = prop((s) => kid(s, 'spPr', 'prstGeom') ?? kid(s, 'spPr', 'custGeom'));
  const preset = geometry?.getAttribute('prst') ?? '';
  const back = document.createElement('div');
  back.style.cssText = 'position:absolute;inset:0';
  back.style.transform = flip(box);
  if (node.localName === 'cxnSp' || preset === 'line' || geometry?.localName === 'custGeom') {
    const solid = paint && paint !== 'none' && !paint.startsWith('linear') && !paint.startsWith('url') ? paint : 'none';
    back.append(drawn(box, geometry, lineColor ?? (geometry?.localName === 'custGeom' ? 'none' : '#000'), lineWidth || 1, node.localName === 'cxnSp' ? 'none' : solid));
  } else {
    if (paint && paint !== 'none') back.style.background = paint;
    if (lineWidth && !shapes[preset]) back.style.border = `${lineWidth}px solid ${lineColor}`;
    if (preset === 'ellipse') back.style.borderRadius = '50%';
    else if (preset.startsWith('round') || preset === 'flowChartAlternateProcess') back.style.borderRadius = `${Math.min(box.w, box.h) * 0.16}px`;
    else if (shapes[preset]) back.style.clipPath = `polygon(${shapes[preset]})`;
  }
  el.append(back);
  if (lineWidth && shapes[preset]) el.append(outline(box, shapes[preset], lineColor!, lineWidth));

  const body = kid(node, 'txBody');
  if (body?.textContent?.trim()) {
    const type = ph ? (ph.getAttribute('type') ?? fromLayout?.getElementsByTagName('p:ph')[0]?.getAttribute('type') ?? 'body') : null;
    const master = kid(layers.master?.root, 'txStyles');
    const general = !type ? kid(master, 'otherStyle') : type === 'title' || type === 'ctrTitle' ? kid(master, 'titleStyle') : kid(master, 'bodyStyle');
    const styles = [kid(body, 'lstStyle'), kid(fromLayout, 'txBody', 'lstStyle'), kid(fromMaster, 'txBody', 'lstStyle'), general];
    el.append(textBody(body, styles, [kid(body, 'bodyPr'), kid(fromLayout, 'txBody', 'bodyPr'), kid(fromMaster, 'txBody', 'bodyPr')], ctx, reference('fontRef')));
  }
  return el;
}

async function picture(node: Element, from: Part, layers: Layers, ctx: Context, place: Place): Promise<Element | null> {
  const ph = placeholder(node);
  const xfrm = kid(node, 'spPr', 'xfrm') ?? (ph ? kid(inherited(layers.layout, ph), 'spPr', 'xfrm') : undefined);
  const own = boxOf(xfrm);
  if (!own) return null;
  const box = place(own);
  const el = frame(box);
  el.style.overflow = 'hidden';
  const url = await image(from, rid(kid(node, 'blipFill', 'blip'), 'embed'), ctx);
  if (!url) return missing(el, kid(node, 'nvPicPr', 'nvPr', 'videoFile') ? 'Video' : 'Picture in a format Jhalak cannot show');
  const crop = kid(node, 'blipFill', 'srcRect');
  const [l, t, r, b] = ['l', 't', 'r', 'b'].map((side) => num(crop, side) / 100000);
  const img = document.createElement('img');
  img.src = url;
  img.style.cssText = `position:absolute;width:${100 / (1 - l - r)}%;height:${100 / (1 - t - b)}%;left:${(-l / (1 - l - r)) * 100}%;top:${(-t / (1 - t - b)) * 100}%`;
  img.style.transform = flip(box);
  if (kid(node, 'spPr', 'prstGeom')?.getAttribute('prst') === 'ellipse') el.style.borderRadius = '50%';
  el.append(img);
  return el;
}

export function missing(el: HTMLElement, what: string) {
  el.style.cssText += ';display:flex;align-items:center;justify-content:center;border:2px dashed #b9b2d2;color:#6b5a94;font-size:18px;text-align:center';
  el.textContent = what;
  return el;
}

async function table(tbl: Element, box: Box, from: Part, ctx: Context): Promise<Element> {
  const el = frame(box);
  el.style.height = 'auto';
  const out = document.createElement('table');
  out.style.cssText = 'border-collapse:collapse;table-layout:fixed;width:100%';
  const widths = document.createElement('colgroup');
  for (const col of kids(kid(tbl, 'tblGrid'), 'gridCol')) {
    const c = document.createElement('col');
    c.style.width = `${num(col, 'w') / EMU}px`;
    widths.append(c);
  }
  out.append(widths);
  const props = kid(tbl, 'tblPr');
  // Table styles live in PowerPoint itself: a heading row and banding stand in for them
  const styled = !!kid(props, 'tableStyleId');
  const accent = ctx.theme.colors.accent1;
  for (const [r, row] of kids(tbl, 'tr').entries()) {
    const tr = out.insertRow();
    tr.style.height = `${num(row, 'h') / EMU}px`;
    const header = r === 0 && props?.getAttribute('firstRow') === '1';
    for (const cell of kids(row, 'tc')) {
      if (cell.getAttribute('hMerge') === '1' || cell.getAttribute('vMerge') === '1') continue;
      const td = tr.insertCell();
      td.colSpan = num(cell, 'gridSpan', 1);
      td.rowSpan = num(cell, 'rowSpan', 1);
      td.style.cssText = 'border:1px solid #b9b2d2;padding:0;position:relative;vertical-align:top';
      let paint = await fill(kid(cell, 'tcPr'), from, ctx);
      if (!paint && styled && accent) {
        const share = header ? 1 : props?.getAttribute('bandRow') === '1' && r % 2 === 1 ? 0.28 : 0.12;
        paint = `rgba(${[0, 2, 4].map((i) => parseInt(accent.slice(i, i + 2), 16)).join(', ')}, ${share})`;
      }
      if (paint && paint !== 'none') td.style.background = paint;
      const body = kid(cell, 'txBody');
      if (body) {
        const text = textBody(body, [kid(body, 'lstStyle')], [kid(body, 'bodyPr')], ctx, header && styled ? '#fff' : undefined);
        text.style.position = 'static';
        td.append(text);
      }
    }
  }
  el.append(out);
  return el;
}

async function graphic(node: Element, from: Part, layers: Layers, ctx: Context, place: Place): Promise<Element[]> {
  const own = boxOf(kid(node, 'xfrm'));
  if (!own) return [];
  const box = place(own);
  const data = kid(node, 'graphic', 'graphicData');
  const tbl = kid(data, 'tbl');
  if (tbl) return [await table(tbl, box, from, ctx)];
  const kind = data?.getAttribute('uri')?.split('/').pop();
  if (kind === 'diagram') {
    // SmartArt: PowerPoint keeps the shapes it drew beside the slide
    const drawing = related(from, 'diagramDrawing');
    const saved = drawing ? await part(ctx.zip, drawing) : null;
    const shift: Place = (b) => ({ ...b, x: b.x + box.x, y: b.y + box.y });
    if (saved) return walk(kid(saved.root, 'spTree'), saved, layers, ctx, shift);
  }
  return [missing(frame(box), kind === 'chart' ? 'Chart (not shown)' : 'Object (not shown)')];
}

/** Everything in a shape tree, back to front. Placeholders of layouts and masters are only patterns. */
async function walk(parent: Element | undefined, from: Part, layers: Layers, ctx: Context, place: Place, patterns = false): Promise<Element[]> {
  const out: (Element | null)[] = [];
  for (const node of kids(parent)) {
    if (patterns && node.localName !== 'grpSp' && placeholder(node)) continue;
    switch (node.localName) {
      case 'sp':
      case 'cxnSp':
        out.push(await shape(node, from, layers, ctx, place));
        break;
      case 'pic':
        out.push(await picture(node, from, layers, ctx, place));
        break;
      case 'graphicFrame':
        out.push(...(await graphic(node, from, layers, ctx, place)));
        break;
      case 'AlternateContent':
        out.push(...(await walk(kid(node, 'Fallback') ?? kid(node, 'Choice'), from, layers, ctx, place, patterns)));
        break;
      case 'grpSp': {
        const xfrm = kid(node, 'grpSpPr', 'xfrm');
        const own = boxOf(xfrm);
        const off = kid(xfrm, 'chOff');
        const ext = kid(xfrm, 'chExt');
        const sx = own && num(ext, 'cx') ? own.w / (num(ext, 'cx') / EMU) : 1;
        const sy = own && num(ext, 'cy') ? own.h / (num(ext, 'cy') / EMU) : 1;
        const inner: Place = own
          ? (b) => place({ ...b, x: own.x + (b.x - num(off, 'x') / EMU) * sx, y: own.y + (b.y - num(off, 'y') / EMU) * sy, w: b.w * sx, h: b.h * sy })
          : place;
        out.push(...(await walk(node, from, layers, ctx, inner, patterns)));
        break;
      }
    }
  }
  return out.filter((e): e is Element => !!e);
}

export interface Deck { width: number; height: number; slides: HTMLElement[]; dispose(): void }

export async function readDeck(bytes: ArrayBuffer): Promise<Deck> {
  const zip = await JSZip.loadAsync(bytes);
  const presentation = await part(zip, 'ppt/presentation.xml');
  if (!presentation) throw new Error('This is not a PowerPoint file.');
  const size = kid(presentation.root, 'sldSz');
  const width = num(size, 'cx', 12192000) / EMU;
  const height = num(size, 'cy', 6858000) / EMU;
  const urls: string[] = [];
  const slides: HTMLElement[] = [];

  const cache = new Map<string, Promise<Part | null>>();
  const load = (path: string | undefined) => {
    if (!path) return Promise.resolve(null);
    if (!cache.has(path)) cache.set(path, part(zip, path));
    return cache.get(path)!;
  };

  for (const id of kids(kid(presentation.root, 'sldIdLst'), 'sldId')) {
    const slide = await load(presentation.rels.get(rid(id, 'id') ?? '')?.target);
    if (!slide) continue;
    const layout = await load(related(slide, 'slideLayout'));
    const master = await load(layout ? related(layout, 'slideMaster') : undefined);
    const themePart = await load(master ? related(master, 'theme') : undefined);

    const elements = kid(themePart?.root, 'themeElements');
    const theme: Theme = {
      colors: Object.fromEntries(
        kids(kid(elements, 'clrScheme')).map((c) => [c.localName, kid(c, 'srgbClr')?.getAttribute('val') ?? kid(c, 'sysClr')?.getAttribute('lastClr') ?? '000000']),
      ),
      major: kid(elements, 'fontScheme', 'majorFont', 'latin')?.getAttribute('typeface') || 'Calibri',
      minor: kid(elements, 'fontScheme', 'minorFont', 'latin')?.getAttribute('typeface') || 'Calibri',
    };
    const mapping = kid(slide.root, 'clrMapOvr', 'overrideClrMapping') ?? kid(master?.root, 'clrMap');
    const map = Object.fromEntries([...(mapping?.attributes ?? [])].map((a) => [a.name, a.value]));
    const ctx: Context = { theme, map, zip, urls };
    const layers: Layers = { slide, layout, master };

    const page = document.createElement('div');
    page.style.cssText = `position:relative;overflow:hidden;width:${width}px;height:${height}px;background:#fff`;

    for (const source of [slide, layout, master]) {
      const bg = kid(source?.root, 'cSld', 'bg');
      if (!source || !bg) continue;
      const paint = kid(bg, 'bgPr') ? await fill(kid(bg, 'bgPr'), source, ctx) : color(kid(bg, 'bgRef'), ctx);
      if (paint && paint !== 'none') page.style.background = paint;
      break;
    }

    const same: Place = (b) => b;
    const plain = (p: Part | null) => p?.root.getAttribute('showMasterSp') !== '0';
    if (master && plain(slide) && plain(layout)) page.append(...(await walk(tree(master), master, layers, ctx, same, true)));
    if (layout && plain(slide)) page.append(...(await walk(tree(layout), layout, layers, ctx, same, true)));
    page.append(...(await walk(tree(slide), slide, layers, ctx, same)));
    slides.push(page);
  }

  return { width, height, slides, dispose: () => urls.forEach(URL.revokeObjectURL) };
}
