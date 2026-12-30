// A PowerPoint 97 to 2003 file as positioned HTML, following [MS-PPT] and [MS-ODRAW]. Close to the
// original, not exact: no animations, and no headers or footers. All text goes in as text, never as markup.
import * as XLSX from 'xlsx';
import { bitmapFile, metafile } from './metafile';
import { flip, frame, missing, outline, shapes, svg, type Box, type Deck } from './pptx';

const PX = 6; // master units (576 to the inch) to one CSS pixel
const EMU = 9525;
const PT = 4 / 3;

// Records

const R = {
  document: 0x03e8, documentAtom: 0x03e9, slideAtom: 0x03ef, environment: 0x03f2, slidePersist: 0x03f3,
  mainMaster: 0x03f8, drawingGroup: 0x040b, drawing: 0x040c, docInfo: 0x07d0, fonts: 0x07d5, colorScheme: 0x07f0,
  placeholder: 0x0bc3, outlineRef: 0x0f9e, textHeader: 0x0f9f, textChars: 0x0fa0, textStyles: 0x0fa1, masterStyle: 0x0fa3,
  ruler: 0x0fa6, textBytes: 0x0fa8, textStyles9: 0x0fac, outlineProps9: 0x0fae, outlineHeader9: 0x0faf, font: 0x0fb7,
  slideNumber: 0x0fd8, slideList: 0x0ff0, progTags: 0x1388, progTag: 0x138a, progData: 0x138b, persist: 0x1772,
  // Drawing records
  dgg: 0xf000, blipStore: 0xf001, dg: 0xf002, group: 0xf003, shape: 0xf004, groupBounds: 0xf009, shapeAtom: 0xf00a,
  options: 0xf00b, textbox: 0xf00d, childAnchor: 0xf00f, anchor: 0xf010, clientData: 0xf011, options2: 0xf121, options3: 0xf122,
};

type Bytes = Uint8Array<ArrayBuffer>;
interface Rec { type: number; instance: number; version: number; data: Bytes }

const u16 = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);
const i16 = (b: Uint8Array, at: number) => (u16(b, at) << 16) >> 16;
const u32 = (b: Uint8Array, at: number) => (u16(b, at) | (u16(b, at + 2) << 16)) >>> 0;
const i32 = (b: Uint8Array, at: number) => u32(b, at) | 0;

function recordAt(b: Bytes, at: number): Rec | undefined {
  if (at < 0 || at + 8 > b.length) return;
  const head = u16(b, at);
  return { version: head & 15, instance: head >> 4, type: u16(b, at + 2), data: b.subarray(at + 8, at + 8 + u32(b, at + 4)) };
}

function kids(r: Rec | undefined): Rec[] {
  const out: Rec[] = [];
  if (!r) return out;
  for (let at = 0; at + 8 <= r.data.length; at += 8 + u32(r.data, at + 4)) out.push(recordAt(r.data, at)!);
  return out;
}
const kid = (r: Rec | undefined, type: number, instance?: number) =>
  kids(r).find((k) => k.type === type && (instance === undefined || k.instance === instance));
const path = (r: Rec | undefined, ...types: number[]) => types.reduce<Rec | undefined>((at, type) => kid(at, type), r);

const wide = new TextDecoder('utf-16le');

// Shapes of a drawing

interface Prop { v: number; data?: Bytes }
type Rect = [left: number, top: number, right: number, bottom: number];

interface Shape {
  type: number;
  id: number;
  flags: number;
  props: Map<number, Prop>;
  anchor?: Rect;
  /** The coordinates a group's children are placed in. */
  inner?: Rect;
  placeholder?: number;
  textbox?: Rec;
  client?: Rec;
  children?: Shape[];
}

const FLIP_H = 0x40;
const FLIP_V = 0x80;
const BACKGROUND = 0x400;
const DELETED = 0x08;

function readProps(r: Rec, into: Map<number, Prop>) {
  // Extra option records name some of the same numbers for other things: the main record wins
  const set = (id: number, p: Prop) => (r.type === R.options || !into.has(id)) && into.set(id, p);
  let data = r.instance * 6;
  for (let i = 0; i < r.instance; i++) {
    const op = u16(r.data, i * 6);
    let v = u32(r.data, i * 6 + 2);
    const id = op & 0x3fff;
    if (op & 0x8000) {
      // Some writers leave the header of an array out of its length
      if (v && (id === 0x145 || id === 0x146 || id === 0x197)) {
        const size = u16(r.data, data + 4);
        if (u16(r.data, data) * (size === 0xfff0 ? 4 : size) === v) v += 6;
      }
      set(id, { v, data: r.data.subarray(data, data + v) });
      data += v;
    } else set(id, { v });
  }
}

function readShape(container: Rec): Shape {
  const shape: Shape = { type: 0, id: 0, flags: 0, props: new Map() };
  for (const r of kids(container)) {
    const b = r.data;
    if (r.type === R.shapeAtom) {
      shape.type = r.instance;
      shape.id = u32(b, 0);
      shape.flags = u32(b, 4);
    } else if (r.type === R.options || r.type === R.options2 || r.type === R.options3) readProps(r, shape.props);
    else if (r.type === R.groupBounds) shape.inner = [i32(b, 0), i32(b, 4), i32(b, 8), i32(b, 12)];
    else if (r.type === R.childAnchor) shape.anchor = [i32(b, 0), i32(b, 4), i32(b, 8), i32(b, 12)];
    else if (r.type === R.anchor) {
      // top, left, right, bottom
      const read = b.length >= 16 ? (i: number) => i32(b, i * 4) : (i: number) => i16(b, i * 2);
      shape.anchor = [read(1), read(0), read(2), read(3)];
    } else if (r.type === R.textbox) shape.textbox = r;
    else if (r.type === R.clientData) {
      shape.client = r;
      const ph = kid(r, R.placeholder);
      if (ph && ph.data[4]) shape.placeholder = ph.data[4];
    }
  }
  return shape;
}

/** The first shape of a group describes the group itself. */
function readGroup(container: Rec): Shape {
  const [own, ...rest] = kids(container);
  const group: Shape = own ? readShape(own) : { type: 0, id: 0, flags: 0, props: new Map() };
  group.children = rest.flatMap((r) => (r.type === R.group ? [readGroup(r)] : r.type === R.shape ? [readShape(r)] : []));
  return group;
}

const everyShape = (s: Shape): Shape[] => [s, ...(s.children ?? []).flatMap(everyShape)];

// Properties are the shape's own, then its master shape's. What neither names keeps the format's default:
// PowerPoint leaves a white fill or a black line unsaid, whatever the drawing's own defaults are

type Chain = Map<number, Prop>[];
const prop = (chain: Chain, id: number) => chain.find((p) => p.has(id))?.get(id);
const value = (chain: Chain, id: number, fallback: number) => prop(chain, id)?.v ?? fallback;
const signed = (chain: Chain, id: number, fallback: number) => value(chain, id, fallback) | 0;

/** A yes or no from a packed set, where the high half says which bits were set. */
function flag(chain: Chain, id: number, bit: number, fallback: boolean) {
  for (const p of chain) {
    const v = p.get(id)?.v;
    if (v !== undefined && v & (bit << 16)) return !!(v & bit);
  }
  return fallback;
}

// Colors

type Rgb = [number, number, number];
const css = ([r, g, b]: Rgb, alpha = 1) => `rgba(${r}, ${g}, ${b}, ${alpha})`;

/** An OfficeArtCOLORREF. `chain` resolves the ones that refer to the shape's own colors. */
function color(ref: number, scheme: Rgb[], chain?: Chain, depth = 0): Rgb {
  const flags = ref >>> 24;
  if (flags & 0x08) return scheme[ref & 0xff] ?? [0, 0, 0];
  if (flags & 0x10 && chain && depth < 2) {
    const which = ref & 0xff;
    const own = which === 0xf2 || which === 0xf1 ? value(chain, 0x1c0, 0x08000001) : which === 0xf5 ? value(chain, 0x183, 0xffffff) : value(chain, 0x181, 0x08000004);
    let base = color(own, scheme, chain, depth + 1);
    const change = (ref >>> 8) & 0x0f;
    const by = ((ref >>> 16) & 0xff) / 255;
    if (change === 1) base = base.map((c) => Math.round(c * by)) as Rgb;
    if (change === 2) base = base.map((c) => Math.round(255 - (255 - c) * by)) as Rgb;
    return base;
  }
  return [ref & 0xff, (ref >>> 8) & 0xff, (ref >>> 16) & 0xff];
}

// Text

interface Para { bullet?: boolean; char?: number; bulletFont?: number; bulletSize?: number; bulletColor?: number; align?: number; line?: number; before?: number; after?: number; margin?: number; indent?: number }
interface Char { bold?: boolean; italic?: boolean; underline?: boolean; shadow?: boolean; font?: number; size?: number; color?: number; position?: number; extra?: number }
interface Level { para: Para; char: Char }

function readPara(b: Uint8Array, at: number): [Para, number] {
  const masks = u32(b, at);
  at += 4;
  const out: Para = {};
  const next = () => ((at += 2), i16(b, at - 2));
  if (masks & 0x0f) {
    const flags = next();
    if (masks & 1) out.bullet = !!(flags & 1);
  }
  if (masks & 0x80) out.char = next() & 0xffff;
  if (masks & 0x10) out.bulletFont = next();
  if (masks & 0x40) out.bulletSize = next();
  if (masks & 0x20) {
    out.bulletColor = u32(b, at);
    at += 4;
  }
  if (masks & 0x800) out.align = next();
  if (masks & 0x1000) out.line = next();
  if (masks & 0x2000) out.before = next();
  if (masks & 0x4000) out.after = next();
  if (masks & 0x100) out.margin = next();
  if (masks & 0x400) out.indent = next();
  if (masks & 0x8000) at += 2;
  if (masks & 0x100000) at += 2 + 4 * u16(b, at);
  if (masks & 0x10000) at += 2;
  if (masks & 0xe0000) at += 2;
  if (masks & 0x200000) at += 2;
  return [out, at];
}

function readChar(b: Uint8Array, at: number): [Char, number] {
  const masks = u32(b, at);
  at += 4;
  const out: Char = {};
  const next = () => ((at += 2), i16(b, at - 2));
  if (masks & 0x3eb7) {
    const style = next() & 0xffff;
    if (masks & 1) out.bold = !!(style & 1);
    if (masks & 2) out.italic = !!(style & 2);
    if (masks & 4) out.underline = !!(style & 4);
    if (masks & 0x10) out.shadow = !!(style & 0x10);
    out.extra = (style >> 10) & 15;
  }
  if (masks & 0x10000) out.font = next();
  if (masks & 0x200000) at += 2;
  if (masks & 0x400000) at += 2;
  if (masks & 0x800000) at += 2;
  if (masks & 0x20000) out.size = next();
  if (masks & 0x40000) {
    out.color = u32(b, at);
    at += 4;
  }
  if (masks & 0x80000) out.position = next();
  return [out, at];
}

function readMasterStyle(r: Rec): Level[] {
  const b = r.data;
  const levels: Level[] = [];
  let at = 2;
  for (let i = 0; i < Math.min(u16(b, 0), 5) && at < b.length; i++) {
    if (r.instance >= 5) at += 2;
    const [para, afterPara] = readPara(b, at);
    const [char, afterChar] = readChar(b, afterPara);
    at = afterChar;
    levels.push({ para, char });
  }
  return levels;
}

type Styles = Map<number, Level[]>;
const readStyles = (from: Rec | undefined, into: Styles) => {
  for (const r of kids(from)) if (r.type === R.masterStyle) into.set(r.instance, readMasterStyle(r));
  return into;
};

/** One piece of text with its formatting, as a text box or the outline holds it. */
interface Block {
  type: number;
  text: string;
  paras: { count: number; level: number; para: Para }[];
  chars: { count: number; char: Char }[];
  numbers: number[];
  ruler?: Rec;
  slideNumbers: number[];
}

function readBlocks(records: Rec[]): Block[] {
  const out: Block[] = [];
  for (const r of records) {
    const b = r.data;
    if (r.type === R.textHeader) out.push({ type: u32(b, 0), text: '', paras: [], chars: [], numbers: [], slideNumbers: [] });
    const block = out.at(-1);
    if (!block) continue;
    if (r.type === R.textChars) block.text = wide.decode(b);
    else if (r.type === R.textBytes) block.text = Array.from(b, (c) => String.fromCharCode(c)).join('');
    else if (r.type === R.ruler) block.ruler = r;
    else if (r.type === R.slideNumber) block.slideNumbers.push(u32(b, 0));
    else if (r.type === R.textStyles) {
      const length = block.text.length + 1;
      let at = 0;
      for (let done = 0; done < length && at + 10 <= b.length; ) {
        const count = u32(b, at);
        const level = u16(b, at + 4);
        const [para, next] = readPara(b, at + 6);
        block.paras.push({ count, level, para });
        at = next;
        done += count;
      }
      for (let done = 0; done < length && at + 8 <= b.length; ) {
        const count = u32(b, at);
        const [char, next] = readChar(b, at + 4);
        block.chars.push({ count, char });
        at = next;
        done += count;
      }
    }
  }
  return out;
}

/** Margins a text box sets for itself. */
function ruler(r: Rec | undefined): Para[] {
  const out: Para[] = [{}, {}, {}, {}, {}];
  if (!r) return out;
  const b = r.data;
  const masks = u32(b, 0);
  let at = 4;
  if (masks & 2) at += 2;
  if (masks & 1) at += 2;
  if (masks & 4) at += 2 + 4 * u16(b, at);
  for (let i = 0; i < 5; i++) {
    if (masks & (8 << i)) (out[i].margin = i16(b, at)), (at += 2);
    if (masks & (0x100 << i)) (out[i].indent = i16(b, at)), (at += 2);
  }
  return out;
}

// Automatic numbers are an addition of PowerPoint 2000, kept apart from the rest

interface Numbering { scheme: number; start: number }

function readNumbering(r: Rec): (Numbering | undefined)[] {
  const b = r.data;
  const out: (Numbering | undefined)[] = [];
  for (let at = 0; at + 12 <= b.length; ) {
    let found: Numbering | undefined;
    const para = u32(b, at);
    at += 4;
    if (para & 0x800000) at += 2;
    if (para & 0x2000000) at += 2;
    if (para & 0x1000000) {
      found = { scheme: u16(b, at), start: u16(b, at + 2) };
      at += 4;
    }
    const char = u32(b, at);
    at += 4;
    if (char & 0x100000) at += 4;
    const info = u32(b, at);
    at += 4;
    if (info & 1) at += 2;
    if (info & 2) at += 2;
    if (info & 4) at += 2;
    if (info & 0x20) at += 4;
    if (info & 0x40) at += 2;
    if (info & 0x200) at += 4 + 4 * u32(b, at);
    out.push(found);
  }
  return out;
}

const progData = (r: Rec | undefined) => kids(kid(r, R.progTags)).filter((t) => t.type === R.progTag).flatMap((t) => kids(kid(t, R.progData)));

function romanNumber(n: number) {
  const marks: [number, string][] = [[50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let out = '';
  for (const [size, mark] of marks) while (n >= size) (out += mark), (n -= size);
  return out;
}

/** TextAutoNumberSchemeEnum: the digits, then what goes around them. */
function numberLabel(scheme: number, n: number) {
  const letter = String.fromCharCode(97 + ((n - 1) % 26));
  const kinds: Record<number, [string, string, string]> = {
    0: [letter, '', '.'], 1: [letter.toUpperCase(), '', '.'], 2: [`${n}`, '', ')'], 3: [`${n}`, '', '.'],
    4: [romanNumber(n), '(', ')'], 5: [romanNumber(n), '', ')'], 6: [romanNumber(n), '', '.'], 7: [romanNumber(n).toUpperCase(), '', '.'],
    8: [letter, '(', ')'], 9: [letter, '', ')'], 10: [letter.toUpperCase(), '(', ')'], 11: [letter.toUpperCase(), '', ')'],
    12: [`${n}`, '(', ')'], 13: [`${n}`, '', ''], 14: [romanNumber(n).toUpperCase(), '(', ')'], 15: [romanNumber(n).toUpperCase(), '', ')'],
  };
  const [digits, open, close] = kinds[scheme] ?? [`${n}`, '', '.'];
  return `${open}${digits}${close}`;
}

// The symbol fonts bullets come from are not on Android
const symbols: Record<string, string> = { l: '●', n: '■', q: '❑', u: '◆', v: '❖', w: '⬥', '§': '▪', Ø: '➢', ü: '✓', û: '✗', è: '➔', ð: '⇨', '¨': '□', '·': '•' };

function bulletText(code: number, font: string) {
  const symbol = /wingdings|symbol|webdings/i.test(font) || (code >= 0xf000 && code <= 0xf0ff);
  if (!symbol) return String.fromCharCode(code);
  return symbols[String.fromCharCode(code & 0xff)] ?? '•';
}

// What a slide is drawn with

interface Context {
  scheme: Rgb[];
  fonts: string[];
  styles: Styles;
  /** Shapes of the masters by id, for what a placeholder inherits. */
  masters: Map<number, Shape>;
  outline: Block[];
  numbering: (type: number) => (Numbering | undefined)[] | undefined;
  picture: (index: number) => Promise<string | undefined>;
  number: number;
  background: string;
}

const chainOf = (shape: Shape, ctx: Context): Chain => {
  const master = ctx.masters.get(shape.props.get(0x301)?.v ?? -1);
  return master ? [shape.props, master.props] : [shape.props];
};

async function fill(chain: Chain, ctx: Context, byDefault: boolean): Promise<string | undefined> {
  if (!flag(chain, 0x1bf, 0x10, byDefault)) return;
  const type = value(chain, 0x180, 0);
  const fore = color(value(chain, 0x181, 0xffffff), ctx.scheme, chain);
  const back = color(value(chain, 0x183, 0xffffff), ctx.scheme, chain);
  const foreAlpha = value(chain, 0x182, 65536) / 65536;
  const backAlpha = value(chain, 0x184, 65536) / 65536;
  if (type === 2 || type === 3) {
    const url = await ctx.picture(value(chain, 0x186, 0));
    return url ? `url("${url}") center / ${type === 2 ? 'auto repeat' : '100% 100% no-repeat'}` : css(fore, foreAlpha);
  }
  if (type === 9) return ctx.background;
  if (type < 4 || type > 8) return css(fore, foreAlpha);

  // Shades run from the first color to the second, or through the list of colors a shape names. The
  // focus says where the far end of that run lands: at an edge, or between two mirrored halves
  const list = shadeColors(chain, ctx) ?? [[css(fore, foreAlpha), 0], [css(back, backAlpha), 1]];
  let focus = signed(chain, 0x18c, 0) / 100;
  let run: [string, number][] = list;
  if (focus < 0) {
    focus = -focus;
    run = list.map(([c, at], i) => [list[list.length - 1 - i][0], at]);
  }
  if (focus <= 0) run = run.map(([c, at]) => [c, 1 - at] as [string, number]).reverse();
  else if (focus < 1) run = [...run.map(([c, at]) => [c, at * focus] as [string, number]), ...run.map(([c, at]) => [c, 1 - at * (1 - focus)] as [string, number]).reverse()];
  const stops = run.map(([c, at]) => `${c} ${Math.round(at * 100)}%`).join(', ');
  if (type === 5 || type === 6) return `radial-gradient(closest-side, ${[...run].reverse().map(([c, at]) => `${c} ${Math.round((1 - at) * 100)}%`).join(', ')})`;
  return `linear-gradient(${180 - signed(chain, 0x18b, 0) / 65536}deg, ${stops})`;
}

/** Colors along a shade, each with its place from 0 to 1. */
function shadeColors(chain: Chain, ctx: Context): [string, number][] | undefined {
  const data = prop(chain, 0x197)?.data;
  if (!data) return;
  const out: [string, number][] = [];
  for (let at = 6; at + 8 <= data.length; at += 8) out.push([css(color(u32(data, at), ctx.scheme, chain)), i32(data, at + 4) / 65536]);
  return out.length > 1 ? out : undefined;
}

function lineOf(chain: Chain, ctx: Context, byDefault: boolean) {
  if (!flag(chain, 0x1ff, 0x08, byDefault)) return;
  return {
    color: css(color(value(chain, 0x1c0, 0x08000001), ctx.scheme, chain), value(chain, 0x1c1, 65536) / 65536),
    width: Math.max(1, value(chain, 0x1cb, 9525) / EMU),
    dashed: value(chain, 0x1ce, 0) !== 0,
  };
}

// Geometry

/** MSOSPT numbers of the shapes drawn as polygons. */
const polygons: Record<number, string> = {
  4: shapes.diamond, 5: shapes.triangle, 6: shapes.rtTriangle, 7: shapes.parallelogram, 8: shapes.trapezoid, 9: shapes.hexagon,
  10: shapes.octagon, 11: shapes.plus, 12: shapes.star5, 13: shapes.rightArrow, 15: shapes.homePlate, 55: shapes.chevron,
  56: shapes.pentagon, 66: shapes.leftArrow, 67: shapes.downArrow, 68: shapes.upArrow, 110: shapes.diamond,
};
const LINES = [20, 32, 33, 34, 35, 36, 37, 38, 39, 40];

function path2d(box: Box, chain: Chain): string {
  const vertices = prop(chain, 0x145)?.data;
  if (!vertices) return '';
  const size = u16(vertices, 4) === 8 ? 8 : 4;
  const left = signed(chain, 0x140, 0);
  const top = signed(chain, 0x141, 0);
  const sx = box.w / (signed(chain, 0x142, 21600) - left || 1);
  const sy = box.h / (signed(chain, 0x143, 21600) - top || 1);
  const points: string[] = [];
  for (let at = 6; at + size <= vertices.length; at += size) {
    const x = size === 8 ? i32(vertices, at) : i16(vertices, at);
    const y = size === 8 ? i32(vertices, at + 4) : i16(vertices, at + 2);
    points.push(`${(x - left) * sx} ${(y - top) * sy}`);
  }
  const segments = prop(chain, 0x146)?.data;
  if (!segments) return points.length ? `M${points.join('L')}` : '';
  let next = 0;
  let out = '';
  for (let at = 6; at + 2 <= segments.length; at += 2) {
    const info = u16(segments, at);
    const kind = info >> 13;
    const count = info & 0x1fff;
    const take = (n: number) => points.slice(next, (next += n)).join(' ');
    if (kind === 0) for (let i = 0; i < (count || 1) && next < points.length; i++) out += `L${take(1)}`;
    else if (kind === 1) for (let i = 0; i < (count || 1) && next + 3 <= points.length; i++) out += `C${take(3)}`;
    else if (kind === 2) out += `M${take(1)}`;
    else if (kind === 3) out += 'Z';
  }
  return out;
}

function strokePath(box: Box, d: string, paint: string, line: ReturnType<typeof lineOf>, chain: Chain): SVGElement {
  const out = svg('svg');
  out.setAttribute('width', String(Math.max(box.w, 1)));
  out.setAttribute('height', String(Math.max(box.h, 1)));
  out.style.cssText = 'position:absolute;left:0;top:0;overflow:visible';
  const shape = svg('path');
  shape.setAttribute('d', d);
  shape.setAttribute('fill', paint);
  shape.setAttribute('stroke', line?.color ?? 'none');
  if (line) shape.setAttribute('stroke-width', String(line.width));
  if (line?.dashed) shape.setAttribute('stroke-dasharray', `${line.width * 4} ${line.width * 3}`);
  out.append(shape);
  return out;
}

/** A straight line with its arrow heads, corner to corner of its box. */
function straight(box: Box, line: NonNullable<ReturnType<typeof lineOf>>, chain: Chain): SVGElement {
  const out = strokePath(box, `M0 0L${box.w} ${box.h}`, 'none', line, chain);
  const angle = Math.atan2(box.h, box.w);
  const size = 6 + line.width * 2;
  const head = (x: number, y: number, towards: number) => {
    const tip = svg('polygon');
    const corner = (turn: number) => `${x - size * Math.cos(towards + turn)},${y - size * Math.sin(towards + turn)}`;
    tip.setAttribute('points', `${x},${y} ${corner(0.45)} ${corner(-0.45)}`);
    tip.setAttribute('fill', line.color);
    out.append(tip);
  };
  if (value(chain, 0x1d0, 0)) head(0, 0, angle + Math.PI);
  if (value(chain, 0x1d1, 0)) head(box.w, box.h, angle);
  return out;
}

/** Decorative lettering, stretched to its box as the original was. */
function wordArt(box: Box, text: string, chain: Chain, ctx: Context): SVGElement {
  const out = svg('svg');
  out.setAttribute('width', String(box.w));
  out.setAttribute('height', String(box.h));
  out.style.cssText = 'position:absolute;left:0;top:0;overflow:visible';
  const font = prop(chain, 0xc5)?.data;
  const lines = text.split(/\r\n?|\n/);
  const line = lineOf(chain, ctx, true);
  lines.forEach((words, i) => {
    const t = svg('text');
    const each = box.h / lines.length;
    t.setAttribute('x', '0');
    t.setAttribute('y', String(each * (i + 0.82)));
    t.setAttribute('textLength', String(box.w));
    t.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    t.setAttribute('font-size', String(each));
    t.setAttribute('font-family', `${font ? wide.decode(font).replace(/[\0"\\]/g, '') : 'Calibri'}, sans-serif`);
    t.setAttribute('fill', css(color(value(chain, 0x181, 0x08000004), ctx.scheme, chain)));
    if (line) {
      t.setAttribute('stroke', line.color);
      t.setAttribute('stroke-width', '1');
    }
    t.textContent = words;
    out.append(t);
  });
  return out;
}

// Text on the slide

/** A style's settings for one level: each level adds to the ones before, in the master and then the base type. */
function styleAt(styles: Styles, type: number, level: number): Level {
  const base: Record<number, number> = { 5: 1, 6: 0, 7: 1, 8: 1 };
  const para: Para = {};
  const char: Char = {};
  const add = (t: number, from: number, to: number) => {
    for (let l = from; l <= to; l++) {
      const found = styles.get(t)?.[l];
      if (found) Object.assign(para, found.para), Object.assign(char, found.char);
    }
  };
  add(type in base ? base[type] : type, 0, level);
  if (type in base) add(type, 0, level);
  return { para, char };
}

function textBox(block: Block, chain: Chain, ctx: Context, numbering: (Numbering | undefined)[] | undefined): HTMLElement {
  const out = document.createElement('div');
  const anchor = value(chain, 0x87, 0);
  const inset = (id: number, standard: number) => signed(chain, id, standard) / EMU;
  const middle = anchor % 3 === 1 ? 'center' : anchor % 3 === 2 ? 'flex-end' : 'flex-start';
  out.style.cssText = `position:absolute;inset:0;display:flex;flex-direction:column;justify-content:${middle};padding:${inset(0x82, 45720)}px ${inset(0x83, 91440)}px ${inset(0x84, 45720)}px ${inset(0x81, 91440)}px`;
  const flow = value(chain, 0x88, 0);
  if (flow === 1 || flow === 3 || flow === 5) out.style.writingMode = 'vertical-rl';
  if (flow === 2) out.style.writingMode = 'sideways-lr';

  let text = block.text;
  for (const at of block.slideNumbers) text = text.slice(0, at) + String(ctx.number).slice(0, 1) + text.slice(at + 1) + String(ctx.number).slice(1);
  const own = ruler(block.ruler);
  const counters: number[] = [];

  let start = 0;
  let paraRun = 0;
  let paraEnd = block.paras[0]?.count ?? Infinity;
  let charRun = 0;
  let charEnd = block.chars[0]?.count ?? Infinity;
  for (const line of text.split('\r')) {
    const end = start + line.length;
    while (start >= paraEnd && paraRun < block.paras.length - 1) paraEnd += block.paras[++paraRun].count;
    const level = Math.min(4, block.paras[paraRun]?.level ?? 0);
    const style = styleAt(ctx.styles, block.type, level);
    const para: Para = { ...style.para, ...block.paras[paraRun]?.para };
    Object.assign(para, own[level]);

    const p = document.createElement('div');
    p.style.whiteSpace = value(chain, 0x85, 0) === 2 ? 'pre' : 'pre-wrap';
    p.style.textAlign = ['left', 'center', 'right', 'justify'][para.align ?? 0] ?? 'left';
    const margin = (para.margin ?? 0) / PX;
    const indent = (para.indent ?? 0) / PX;
    p.style.marginLeft = `${margin}px`;
    p.style.textIndent = `${indent - margin}px`;

    const paint = (el: HTMLElement, char: Char, piece = true) => {
      const size = (char.size ?? 18) * PT;
      el.style.fontSize = `${size}px`;
      const font = ctx.fonts[char.font ?? 0] ?? 'Calibri';
      el.style.fontFamily = `"${font.replace(/["\\]/g, '')}", Calibri, sans-serif`;
      const ref = char.color ?? 0x01000000;
      const index = ref >>> 24;
      const ink = index === 0xfe ? color(ref & 0xffffff, ctx.scheme) : (ctx.scheme[index] ?? ctx.scheme[1]);
      el.style.color = css(ink);
      if (!piece) return;
      if (char.bold) el.style.fontWeight = '700';
      if (char.italic) el.style.fontStyle = 'italic';
      if (char.underline) el.style.textDecoration = 'underline';
      if (char.shadow) el.style.textShadow = `${size / 18}px ${size / 18}px 0 rgba(0, 0, 0, 0.45)`;
      if (char.position) {
        el.style.verticalAlign = char.position > 0 ? 'super' : 'sub';
        el.style.fontSize = `${size * 0.66}px`;
      }
    };

    // The pieces of this paragraph, one for each run of the same formatting
    let first: Char | undefined;
    for (let at = start; at <= end; ) {
      while (at >= charEnd && charRun < block.chars.length - 1) charEnd += block.chars[++charRun].count;
      const char: Char = { ...style.char, ...block.chars[charRun]?.char };
      first ??= char;
      if (at >= end) break;
      const to = Math.min(end, charRun < block.chars.length - 1 ? charEnd : end);
      const span = document.createElement('span');
      span.textContent = text.slice(at, to).replaceAll('\v', '\n');
      paint(span, char);
      p.append(span);
      at = to;
    }
    paint(p, first!, false);
    const size = (first!.size ?? 18) * PT;

    const spacing = para.line ?? 100;
    p.style.lineHeight = spacing >= 0 ? String((spacing / 100) * 1.2) : `${-spacing / PX}px`;
    const gap = (v = 0) => (v >= 0 ? (v / 100) * size * 1.2 : -v / PX);
    p.style.marginTop = `${start ? gap(para.before) : 0}px`;
    p.style.marginBottom = `${gap(para.after)}px`;

    const auto = para.bullet ? numbering?.[first!.extra ?? 0] ?? numbering?.[0] : undefined;
    counters.length = level + 1;
    if (!line) p.append(document.createElement('br'));
    else if (para.bullet) {
      const mark = document.createElement('span');
      if (auto) {
        counters[level] = (counters[level] ?? auto.start - 1) + 1;
        mark.textContent = numberLabel(auto.scheme, counters[level]);
      } else mark.textContent = bulletText(para.char ?? 0x2022, ctx.fonts[para.bulletFont ?? -1] ?? '');
      const wide = margin - indent;
      mark.style.cssText = `display:inline-block;text-indent:0;min-width:${wide > 0 ? wide : size * 0.8}px;padding-right:${wide > 0 ? 0 : 4}px`;
      const ref = para.bulletColor;
      if (ref !== undefined && ref >>> 24 !== 0xff) mark.style.color = css(ref >>> 24 === 0xfe ? color(ref & 0xffffff, ctx.scheme) : (ctx.scheme[ref >>> 24] ?? ctx.scheme[1]));
      if (para.bulletSize && para.bulletSize > 0) mark.style.fontSize = `${para.bulletSize}%`;
      p.prepend(mark);
    } else counters.length = level;
    out.append(p);
    start = end + 1;
  }
  return out;
}

/** The text of a shape: its own, or the one it points to in the outline. */
function blockOf(shape: Shape, ctx: Context): { block: Block; numbering?: (Numbering | undefined)[] } | undefined {
  const records = kids(shape.textbox);
  const pointer = records.find((r) => r.type === R.outlineRef);
  const own = progData(shape.client).find((r) => r.type === R.textStyles9);
  if (pointer) {
    const block = ctx.outline[u32(pointer.data, 0)];
    if (!block) return;
    // Formatting written beside the reference belongs to the referenced text
    const local = readBlocks([{ type: R.textHeader, instance: 0, version: 0, data: new Uint8Array(4) }, ...records])[0];
    return { block: { ...block, ruler: local.ruler ?? block.ruler }, numbering: own ? readNumbering(own) : ctx.numbering(block.type) };
  }
  const block = readBlocks(records)[0];
  return block && { block, numbering: own ? readNumbering(own) : ctx.numbering(block.type) };
}

// Drawing

type Place = (anchor: Rect) => Box;

const slidePlace: Place = ([left, top, right, bottom]) => ({ x: left / PX, y: top / PX, w: (right - left) / PX, h: (bottom - top) / PX, rot: 0, flipH: false, flipV: false });

async function draw(shape: Shape, ctx: Context, place: Place, master: boolean): Promise<Element[]> {
  if (shape.flags & (DELETED | BACKGROUND)) return [];
  // Placeholders of a master are only patterns for the slides
  if (master && shape.placeholder) return [];
  const chain = chainOf(shape, ctx);
  if (flag(chain, 0x3bf, 0x02, false)) return [];
  const anchor = shape.anchor ?? ctx.masters.get(shape.props.get(0x301)?.v ?? -1)?.anchor;

  if (shape.children) {
    let inside = place;
    if (anchor && shape.inner) {
      const to = place(anchor);
      const [left, top, right, bottom] = shape.inner;
      const sx = to.w / (right - left || 1);
      const sy = to.h / (bottom - top || 1);
      inside = ([l, t, r, b]) => ({ x: to.x + (l - left) * sx, y: to.y + (t - top) * sy, w: (r - l) * sx, h: (b - t) * sy, rot: 0, flipH: false, flipV: false });
    }
    const all: Element[] = [];
    for (const child of shape.children) all.push(...(await draw(child, ctx, inside, master)));
    return all;
  }
  if (!anchor) return [];

  const box = place(anchor);
  box.rot = signed(chain, 0x04, 0) / 65536;
  box.flipH = !!(shape.flags & FLIP_H);
  box.flipV = !!(shape.flags & FLIP_V);
  // Turned near a quarter, the anchor is that of the turned shape
  const turned = ((box.rot % 180) + 180) % 180;
  if (turned >= 45 && turned < 135) {
    const { x, y, w, h } = box;
    Object.assign(box, { x: x + (w - h) / 2, y: y + (h - w) / 2, w: h, h: w });
  }
  const el = frame(box);
  const back = document.createElement('div');
  back.style.cssText = 'position:absolute;inset:0';
  back.style.transform = flip(box);
  el.append(back);

  const picture = prop([shape.props], 0x104)?.v;
  const art = prop(chain, 0xc0)?.data;
  const plain = !shape.placeholder && shape.type !== 75 && shape.type !== 202;

  if (picture) {
    back.style.overflow = 'hidden';
    const url = await ctx.picture(picture);
    if (!url) missing(back, 'Picture in a format Jhalak cannot show');
    else {
      const [t, b, l, r] = [0x100, 0x101, 0x102, 0x103].map((id) => signed(chain, id, 0) / 65536);
      const img = document.createElement('img');
      img.src = url;
      img.style.cssText = `position:absolute;width:${100 / (1 - l - r)}%;height:${100 / (1 - t - b)}%;left:${(-l / (1 - l - r)) * 100}%;top:${(-t / (1 - t - b)) * 100}%`;
      back.append(img);
    }
    const line = lineOf(chain, ctx, false);
    if (line) back.style.border = `${line.width}px ${line.dashed ? 'dashed' : 'solid'} ${line.color}`;
  } else if (art && shape.type >= 136 && shape.type <= 175) {
    back.style.transform = '';
    back.append(wordArt(box, wide.decode(art).replace(/\0+$/, ''), chain, ctx));
  } else if (LINES.includes(shape.type)) {
    const line = lineOf(chain, ctx, true);
    if (line) back.append(straight(box, line, chain));
  } else {
    const paint = await fill(chain, ctx, plain);
    const line = lineOf(chain, ctx, plain);
    const points = polygons[shape.type];
    const free = shape.type === 0 ? path2d(box, chain) : '';
    if (free) {
      const solid = paint && !paint.includes('gradient') && !paint.startsWith('url') ? paint : 'none';
      back.append(strokePath(box, free, free.includes('Z') ? solid : 'none', line, chain));
    } else {
      if (paint) back.style.background = paint;
      if (line && !points) back.style.border = `${line.width}px ${line.dashed ? 'dashed' : 'solid'} ${line.color}`;
      if (shape.type === 3 || shape.type === 63) back.style.borderRadius = '50%';
      else if (shape.type === 2 || shape.type === 62 || shape.type === 116 || shape.type === 176) back.style.borderRadius = `${Math.min(box.w, box.h) * (shape.type === 116 ? 0.5 : 0.16)}px`;
      else if (points) back.style.clipPath = `polygon(${points})`;
      if (line && points) el.append(outline(box, points, line.color, line.width));
      if (paint && flag(chain, 0x23f, 0x02, false)) {
        const shade = css(color(value(chain, 0x201, 0x808080), ctx.scheme, chain), value(chain, 0x204, 65536) / 65536);
        back.style.boxShadow = `${signed(chain, 0x205, 25400) / EMU}px ${signed(chain, 0x206, 25400) / EMU}px 0 ${shade}`;
      }
    }
  }

  const found = shape.textbox ? blockOf(shape, ctx) : undefined;
  if (found && found.block.text.trim()) el.append(textBox(found.block, chain, ctx, found.numbering));
  return [el];
}

// The file

function stream(file: ReturnType<typeof XLSX.CFB.read>, name: string): Bytes | undefined {
  const entry = XLSX.CFB.find(file, `/${name}`);
  return entry?.content ? Uint8Array.from(entry.content as ArrayLike<number>) : undefined;
}

/** Where each numbered object of the file starts, from the latest save back to the first. */
function persisted(main: Bytes, current: Uint8Array) {
  const offsets = new Map<number, number>();
  let document = 0;
  let edit = u32(current, 16);
  const seen = new Set<number>();
  while (edit && !seen.has(edit)) {
    seen.add(edit);
    const r = recordAt(main, edit);
    if (!r) break;
    if (r.data.length >= 32 && u32(r.data, 28)) throw new Error('This presentation is protected with a password.');
    document ||= u32(r.data, 16);
    const list = recordAt(main, u32(r.data, 12));
    if (list?.type === R.persist) {
      for (let at = 0; at + 4 <= list.data.length; ) {
        const head = u32(list.data, at);
        at += 4;
        for (let i = 0; i < head >>> 20; i++, at += 4) {
          const id = (head & 0xfffff) + i;
          if (!offsets.has(id)) offsets.set(id, u32(list.data, at));
        }
      }
    }
    edit = u32(r.data, 8);
  }
  return { at: (id: number) => recordAt(main, offsets.get(id) ?? -1), document };
}

/** Pictures are kept in one stream, and shapes name them by number. */
function pictures(store: Rec | undefined, delay: Bytes | undefined, urls: string[]) {
  const entries = kids(store);
  const made = new Map<number, Promise<string | undefined>>();

  async function make(entry: Rec): Promise<string | undefined> {
    const b = entry.data;
    const offset = u32(b, 28);
    const own = b.length > 36 + b[33] ? recordAt(b, 36 + b[33]) : undefined;
    const blip = own ?? (delay ? recordAt(delay, offset) : undefined);
    if (!blip) return;
    const ids = blip.instance & 1 ? 32 : 16;
    let out: Blob | undefined;
    if (blip.type === 0xf01d || blip.type === 0xf02a) out = new Blob([blip.data.subarray(ids + 1)], { type: 'image/jpeg' });
    else if (blip.type === 0xf01e) out = new Blob([blip.data.subarray(ids + 1)], { type: 'image/png' });
    else if (blip.type === 0xf01f) out = bitmapFile(blip.data.subarray(ids + 1));
    else if (blip.type === 0xf01a || blip.type === 0xf01b) {
      const head = blip.data.subarray(ids, ids + 34);
      let data: Bytes = blip.data.subarray(ids + 34, ids + 34 + u32(head, 28));
      if (head[32] === 0) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
      const canvas = await metafile(data, blip.type === 0xf01a ? 'emf' : 'wmf', i32(head, 20) / EMU, i32(head, 24) / EMU);
      out = canvas && ((await new Promise<Blob | null>((done) => canvas.toBlob(done))) ?? undefined);
    }
    if (!out) return;
    const url = URL.createObjectURL(out);
    urls.push(url);
    return url;
  }

  return (index: number) => {
    const entry = entries[index - 1];
    if (!entry) return Promise.resolve(undefined);
    if (!made.has(index)) made.set(index, make(entry).catch(() => undefined));
    return made.get(index)!;
  };
}

const drawingOf = (container: Rec | undefined) => path(container, R.drawing, R.dg);
const treeOf = (container: Rec | undefined) => {
  const group = kid(drawingOf(container), R.group);
  return group ? readGroup(group) : undefined;
};
const backgroundOf = (container: Rec | undefined) => {
  const shape = kids(drawingOf(container)).filter((r) => r.type === R.shape).map(readShape).find((s) => s.flags & BACKGROUND);
  return shape;
};
const schemeOf = (container: Rec | undefined): Rgb[] | undefined => {
  const atom = kid(container, R.colorScheme, 1);
  return atom && Array.from({ length: 8 }, (_, i) => [atom.data[i * 4], atom.data[i * 4 + 1], atom.data[i * 4 + 2]] as Rgb);
};

const standard: Rgb[] = [[255, 255, 255], [0, 0, 0], [128, 128, 128], [0, 0, 0], [187, 224, 227], [51, 51, 153], [0, 153, 153], [153, 204, 0]];

export async function readPpt(bytes: ArrayBuffer): Promise<Deck> {
  const file = XLSX.CFB.read(new Uint8Array(bytes), { type: 'array' });
  const main = stream(file, 'PowerPoint Document');
  const current = stream(file, 'Current User');
  if (!main || !current) throw new Error('This is not a PowerPoint 97 to 2003 file.');
  if (u32(current, 12) === 0xf3d1c4df) throw new Error('This presentation is protected with a password.');

  const objects = persisted(main, current);
  const doc = objects.at(objects.document);
  if (doc?.type !== R.document) throw new Error('This presentation is damaged.');
  const atom = kid(doc, R.documentAtom)!;
  const width = i32(atom.data, 0) / PX;
  const height = i32(atom.data, 4) / PX;

  const environment = kid(doc, R.environment);
  const fonts: string[] = [];
  for (const r of kids(kid(environment, R.fonts))) if (r.type === R.font) fonts[r.instance] = wide.decode(r.data.subarray(0, 64)).split('\0')[0];
  const shared = readStyles(environment, new Map());

  const drawingGroup = path(doc, R.drawingGroup, R.dgg);
  const urls: string[] = [];
  const picture = pictures(kid(drawingGroup, R.blipStore), stream(file, 'Pictures'), urls);

  // The slide lists name each slide and master, and hold the outline's text after each slide
  const listOf = (instance: number) => {
    const entries: { ref: number; id: number; records: Rec[] }[] = [];
    for (const r of kids(kid(doc, R.slideList, instance))) {
      if (r.type === R.slidePersist) entries.push({ ref: u32(r.data, 0), id: u32(r.data, 12), records: [] });
      else entries.at(-1)?.records.push(r);
    }
    return entries;
  };
  const masters = new Map(listOf(1).map((m) => [m.id, objects.at(m.ref)]));

  // Automatic numbers of outline text, by slide and sort of text
  const numbers = new Map<string, (Numbering | undefined)[]>();
  const extras = progData(kid(doc, R.docInfo)).find((r) => r.type === R.outlineProps9);
  let key = '';
  for (const r of kids(extras)) {
    if (r.type === R.outlineHeader9) key = `${u32(r.data, 0)}:${u32(r.data, 4)}`;
    else if (r.type === R.textStyles9) numbers.set(key, readNumbering(r));
  }

  const slides: HTMLElement[] = [];
  for (const [index, entry] of listOf(0).entries()) {
    const slide = objects.at(entry.ref);
    const page = document.createElement('div');
    page.style.cssText = `position:relative;overflow:hidden;width:${width}px;height:${height}px;background:#fff`;
    slides.push(page);
    const outlineText = readBlocks(entry.records);
    try {
      const info = kid(slide, R.slideAtom)!.data;
      const masterId = u32(info, 12);
      const flags = u16(info, 20);
      // A title master sits between the slide and the main master
      let master = masters.get(masterId);
      const chain: Rec[] = [];
      while (master && !chain.includes(master)) {
        chain.push(master);
        if (master.type === R.mainMaster) break;
        master = masters.get(u32(kid(master, R.slideAtom)!.data, 12));
      }
      const top = chain.at(-1);
      const follows = (r: Rec | undefined, bit: number) => !!(u16(kid(r, R.slideAtom)!.data, 20) & bit);

      let scheme = schemeOf(slide);
      if (flags & 2 || !scheme) scheme = schemeOf(chain[0]) ?? schemeOf(top) ?? standard;
      // Text outside the placeholders (type 4) follows the document's defaults, not the master's
      const styles = new Map([...shared, ...readStyles(top, new Map())]);
      const other = shared.get(4);
      if (other) styles.set(4, other);
      const byId = new Map<number, Shape>();
      for (const m of chain) {
        const tree = treeOf(m);
        if (tree) for (const s of everyShape(tree)) byId.set(s.id, s);
      }
      const ctx: Context = {
        scheme, fonts, styles, masters: byId, picture,
        outline: outlineText,
        numbering: (type) => numbers.get(`${entry.id}:${type}`),
        number: index + 1,
        background: css(scheme[0]),
      };

      let ground: Rec | undefined = slide;
      if (flags & 4) ground = chain.find((m) => m.type === R.mainMaster || !follows(m, 4));
      const background = backgroundOf(ground);
      if (background) {
        const paint = await fill([background.props], ctx, true);
        if (paint) ctx.background = paint;
      }
      page.style.background = ctx.background;

      if (flags & 1) {
        // The main master's drawings, then the title master's over them
        const layers = chain[0]?.type === R.mainMaster || !follows(chain[0], 1) ? chain.slice(0, 1) : [...chain].reverse();
        for (const m of layers) {
          const tree = treeOf(m);
          if (tree) page.append(...(await draw(tree, { ...ctx, outline: [] }, slidePlace, true)));
        }
      }
      const tree = treeOf(slide);
      if (tree) page.append(...(await draw(tree, ctx, slidePlace, false)));
    } catch {
      // One slide that cannot be drawn still shows its words
      page.replaceChildren();
      page.style.cssText += ';padding:32px;font-size:24px;white-space:pre-wrap;color:#000;background:#fff';
      page.textContent = outlineText.map((b) => b.text.replace(/[\r\v]/g, '\n')).join('\n\n');
    }
  }
  if (!slides.length) throw new Error('No slides were found.');

  return { width, height, slides, dispose: () => urls.forEach(URL.revokeObjectURL) };
}
