// Windows metafiles (WMF and EMF), the vector pictures of old Office files, drawn on a canvas.
// The calls clip art and charts are made of are followed, the rest are passed over.

interface Pen { color: string; width: number }
interface Font { height: number; weight: number; italic: boolean; face: string; angle: number }
type Thing = { pen: Pen | null } | { brush: string | null } | { font: Font } | null;
type Point = [number, number];

interface State {
  pen: Pen | null;
  brush: string | null;
  font: Font;
  ink: string;
  align: number;
  rule: CanvasFillRule;
  world: DOMMatrix;
  mapped: boolean;
  windowAt: Point;
  windowSize: Point | null;
  viewAt: Point;
  viewSize: Point | null;
  at: Point;
}

const fresh = (): State => ({
  pen: { color: '#000', width: 0 }, brush: '#fff', font: { height: 12, weight: 400, italic: false, face: 'Arial', angle: 0 },
  ink: '#000', align: 0, rule: 'evenodd', world: new DOMMatrix(), mapped: false,
  windowAt: [0, 0], windowSize: null, viewAt: [0, 0], viewSize: null, at: [0, 0],
});

const colorOf = (v: number) => `rgb(${v & 255}, ${(v >> 8) & 255}, ${(v >> 16) & 255})`;

/** A device independent bitmap with the file header it is missing. */
export function bitmapFile(dib: Uint8Array): Blob {
  const data = new DataView(dib.buffer, dib.byteOffset, dib.byteLength);
  const header = data.getUint32(0, true);
  const bits = header === 12 ? data.getUint16(10, true) : data.getUint16(14, true);
  const colors = (header > 12 && data.getUint32(32, true)) || (bits <= 8 ? 1 << bits : 0);
  const masks = header === 40 && data.getUint32(16, true) === 3 ? 12 : 0;
  const out = new Uint8Array(14 + dib.length);
  const head = new DataView(out.buffer);
  head.setUint16(0, 0x4d42, true);
  head.setUint32(2, out.length, true);
  head.setUint32(10, 14 + header + masks + colors * (header === 12 ? 3 : 4), true);
  out.set(dib, 14);
  return new Blob([out], { type: 'image/bmp' });
}

class Painter {
  state = fresh();
  private stack: State[] = [];
  private path: Path2D | null = null;
  drawn = false;

  constructor(private ctx: CanvasRenderingContext2D, private base: () => DOMMatrix) {}

  save() {
    this.stack.push({ ...this.state });
    this.ctx.save();
  }
  restore(levels = -1) {
    for (let i = 0; i < Math.max(1, -levels) && this.stack.length; i++) {
      this.state = this.stack.pop()!;
      this.ctx.restore();
    }
  }

  private matrix(): DOMMatrix {
    const s = this.state;
    let m = this.base();
    if (s.mapped && s.windowSize && s.viewSize) {
      m = m.translate(...s.viewAt).scale(s.viewSize[0] / s.windowSize[0], s.viewSize[1] / s.windowSize[1]).translate(-s.windowAt[0], -s.windowAt[1]);
    }
    return m.multiply(s.world);
  }
  point([x, y]: Point): Point {
    const p = this.matrix().transformPoint({ x, y });
    return [p.x, p.y];
  }
  private get scale() {
    const m = this.matrix();
    return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
  }

  // While a path is being recorded, shapes join it. Otherwise each is painted as it comes
  begin() {
    this.path = new Path2D();
  }
  private shape(build: (path: Path2D) => void, filled: boolean, stroked = true) {
    if (this.path) return build(this.path);
    const path = new Path2D();
    build(path);
    this.paint(path, filled, stroked);
  }
  private paint(path: Path2D, filled: boolean, stroked: boolean) {
    const { pen, brush, rule } = this.state;
    if (filled && brush) {
      this.ctx.fillStyle = brush;
      this.ctx.fill(path, rule);
      this.drawn = true;
    }
    if (stroked && pen) {
      this.ctx.strokeStyle = pen.color;
      this.ctx.lineWidth = Math.max(1, pen.width * this.scale);
      this.ctx.lineJoin = 'round';
      this.ctx.stroke(path);
      this.drawn = true;
    }
  }
  finish(filled: boolean, stroked: boolean) {
    if (this.path) this.paint(this.path, filled, stroked);
    this.path = null;
  }
  end() {
    // The path stays for the call that paints it
  }
  clip() {
    if (this.path) this.ctx.clip(this.path, this.state.rule);
    this.path = null;
  }
  close() {
    this.path?.closePath();
  }

  move(to: Point) {
    this.state.at = to;
    this.path?.moveTo(...this.point(to));
  }
  lines(points: Point[], closed: boolean, fromHere = false) {
    const all = fromHere ? [this.state.at, ...points] : points;
    if (!all.length) return;
    this.shape((path) => {
      // A path being recorded carries on from where it stands
      if (!(fromHere && this.path)) path.moveTo(...this.point(all[0]));
      for (const p of all.slice(1)) path.lineTo(...this.point(p));
      if (closed) path.closePath();
    }, closed);
    if (fromHere) this.state.at = points.at(-1) ?? this.state.at;
  }
  many(groups: Point[][], closed: boolean) {
    this.shape((path) => {
      for (const points of groups) {
        points.forEach((p, i) => (i ? path.lineTo(...this.point(p)) : path.moveTo(...this.point(p))));
        if (closed) path.closePath();
      }
    }, closed);
  }
  curves(points: Point[], fromHere: boolean) {
    const all = fromHere ? [this.state.at, ...points] : points;
    this.shape((path) => {
      if (!(fromHere && this.path)) path.moveTo(...this.point(all[0]));
      for (let i = 1; i + 2 < all.length; i += 3) path.bezierCurveTo(...this.point(all[i]), ...this.point(all[i + 1]), ...this.point(all[i + 2]));
    }, false);
    if (fromHere) this.state.at = points.at(-1) ?? this.state.at;
  }
  box(l: number, t: number, r: number, b: number, round = 0) {
    this.shape((path) => {
      const part = new Path2D();
      if (round) part.roundRect(Math.min(l, r), Math.min(t, b), Math.abs(r - l), Math.abs(b - t), round);
      else part.rect(l, t, r - l, b - t);
      path.addPath(part, this.matrix());
    }, true);
  }
  /** An ellipse, or part of one between the two points that aim at its ends. */
  oval(l: number, t: number, r: number, b: number, from?: Point, to?: Point, kind: 'arc' | 'pie' | 'chord' = 'arc') {
    const cx = (l + r) / 2;
    const cy = (t + b) / 2;
    const rx = Math.abs(r - l) / 2;
    const ry = Math.abs(b - t) / 2;
    const angle = (p: Point) => Math.atan2((p[1] - cy) / (ry || 1), (p[0] - cx) / (rx || 1));
    this.shape((path) => {
      const part = new Path2D();
      if (kind === 'pie' && from) part.moveTo(cx, cy);
      part.ellipse(cx, cy, rx, ry, 0, from ? angle(from) : 0, to ? angle(to) : Math.PI * 2, !!from);
      if (!from || kind !== 'arc') part.closePath();
      path.addPath(part, this.matrix());
    }, !from || kind !== 'arc');
  }

  text(words: string, at: Point, width = 0) {
    const { font, ink, align } = this.state;
    const [x, y] = this.point(align & 1 ? this.state.at : at);
    const size = Math.max(1, Math.abs(font.height) * this.scale);
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((-font.angle / 1800) * Math.PI);
    ctx.font = `${font.italic ? 'italic ' : ''}${font.weight} ${size}px "${font.face.replace(/["\\]/g, '')}", Carlito, sans-serif`;
    ctx.textAlign = (align & 6) === 6 ? 'center' : align & 2 ? 'right' : 'left';
    ctx.textBaseline = (align & 24) === 24 ? 'alphabetic' : align & 8 ? 'bottom' : 'top';
    ctx.fillStyle = ink;
    ctx.fillText(words, 0, 0, width ? width * this.scale : undefined);
    ctx.restore();
    this.drawn = true;
  }

  async bitmap(dib: Uint8Array, x: number, y: number, w: number, h: number, rop: number, source?: [number, number, number, number]) {
    const image = await createImageBitmap(bitmapFile(dib));
    const [sx, sy, sw, sh] = source ?? [0, 0, image.width, image.height];
    const [ax, ay] = this.point([x, y]);
    const [bx, by] = this.point([x + w, y + h]);
    const ctx = this.ctx;
    ctx.save();
    // Old clip art cuts out its background with a mask and two of these
    ctx.globalCompositeOperation = rop === 0x8800c6 ? 'multiply' : rop === 0xee0086 ? 'screen' : rop === 0x660046 ? 'difference' : 'source-over';
    ctx.translate(Math.min(ax, bx), Math.min(ay, by));
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, Math.abs(bx - ax), Math.abs(by - ay));
    ctx.restore();
    image.close();
    this.drawn = true;
  }
}

async function playEmf(data: Uint8Array, canvas: HTMLCanvasElement) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const i32 = (at: number) => view.getInt32(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  const i16 = (at: number) => view.getInt16(at, true);
  const float = (at: number) => view.getFloat32(at, true);
  if (data.length < 88 || u32(0) !== 1) return false;

  const [left, top, right, bottom] = [i32(8), i32(12), i32(16), i32(20)];
  const ctx = canvas.getContext('2d')!;
  const base = () => new DOMMatrix().scale(canvas.width / (right - left + 1), canvas.height / (bottom - top + 1)).translate(-left, -top);
  const paint = new Painter(ctx, base);
  const things = new Map<number, Thing>();
  const stock: Record<number, Thing> = {
    0: { brush: '#fff' }, 1: { brush: '#c0c0c0' }, 2: { brush: '#808080' }, 3: { brush: '#404040' }, 4: { brush: '#000' }, 5: { brush: null },
    6: { pen: { color: '#fff', width: 0 } }, 7: { pen: { color: '#000', width: 0 } }, 8: { pen: null },
  };

  for (let at = 0; at + 8 <= data.length; ) {
    const type = u32(at);
    const size = u32(at + 4);
    if (size < 8 || at + size > data.length) break;
    const p = at + 8;
    const s = paint.state;
    const pair = (o: number): Point => [i32(o), i32(o + 4)];
    const points = (o: number, n: number, short: boolean): Point[] =>
      Array.from({ length: n }, (_, i) => (short ? [i16(o + i * 4), i16(o + i * 4 + 2)] : [i32(o + i * 8), i32(o + i * 8 + 4)]));
    const rect = (o: number) => [i32(o), i32(o + 4), i32(o + 8), i32(o + 12)] as const;
    const dib = (offset: number, length: number, bitsAt: number, bitsLength: number) => {
      // The header and the pixels may be apart: a bitmap file wants them together
      const out = new Uint8Array(length + bitsLength);
      out.set(data.subarray(at + offset, at + offset + length));
      out.set(data.subarray(at + bitsAt, at + bitsAt + bitsLength), length);
      return out;
    };

    if (type === 14) break;
    else if (type === 9) s.windowSize = pair(p);
    else if (type === 10) s.windowAt = pair(p);
    else if (type === 11) s.viewSize = pair(p);
    else if (type === 12) s.viewAt = pair(p);
    else if (type === 17) s.mapped = u32(p) === 7 || u32(p) === 8;
    else if (type === 19) s.rule = u32(p) === 1 ? 'evenodd' : 'nonzero';
    else if (type === 22) s.align = u32(p);
    else if (type === 24) s.ink = colorOf(u32(p));
    else if (type === 27) paint.move(pair(p));
    else if (type === 54) paint.lines([pair(p)], false, true);
    else if (type === 33) paint.save();
    else if (type === 34) paint.restore(i32(p));
    else if (type === 35 || type === 36) {
      const m = new DOMMatrix([float(p), float(p + 4), float(p + 8), float(p + 12), float(p + 16), float(p + 20)]);
      const mode = type === 35 ? 4 : u32(p + 24);
      s.world = mode === 1 ? new DOMMatrix() : mode === 2 ? s.world.multiply(m) : mode === 3 ? m.multiply(s.world) : m;
    } else if (type === 38) things.set(u32(p), { pen: (u32(p + 4) & 15) === 5 ? null : { width: i32(p + 8), color: colorOf(u32(p + 16)) } });
    else if (type === 95) things.set(u32(p), { pen: (u32(p + 20) & 15) === 5 ? null : { width: u32(p + 24), color: colorOf(u32(p + 32)) } });
    else if (type === 39) things.set(u32(p), { brush: u32(p + 4) === 1 ? null : colorOf(u32(p + 8)) });
    else if (type === 82) {
      const face = new TextDecoder('utf-16le').decode(data.subarray(p + 32, p + 96)).split('\0')[0];
      things.set(u32(p), { font: { height: i32(p + 4), angle: i32(p + 12), weight: i32(p + 20) || 400, italic: !!data[p + 24], face } });
    } else if (type === 37) {
      const id = u32(p);
      const thing = id & 0x80000000 ? stock[id & 0x7fffffff] : things.get(id);
      if (thing) Object.assign(s, thing);
    } else if (type === 40) things.delete(u32(p));
    else if (type === 3 || type === 4 || type === 86 || type === 87) paint.lines(points(p + 20, u32(p + 16), type > 80), type === 3 || type === 86);
    else if (type === 6 || type === 89) paint.lines(points(p + 20, u32(p + 16), type > 80), false, true);
    else if (type === 2 || type === 85) paint.curves(points(p + 20, u32(p + 16), type > 80), false);
    else if (type === 5 || type === 88) paint.curves(points(p + 20, u32(p + 16), type > 80), true);
    else if (type === 7 || type === 8 || type === 90 || type === 91) {
      const count = u32(p + 16);
      const short = type > 80;
      let next = p + 24 + count * 4;
      const groups = Array.from({ length: count }, (_, i) => {
        const n = u32(p + 24 + i * 4);
        const group = points(next, n, short);
        next += n * (short ? 4 : 8);
        return group;
      });
      paint.many(groups, type === 8 || type === 91);
    } else if (type === 42) paint.oval(...rect(p));
    else if (type === 43) paint.box(...rect(p));
    else if (type === 44) paint.box(...rect(p), Math.abs(i32(p + 16)) / 2);
    else if (type >= 45 && type <= 47) paint.oval(...rect(p), pair(p + 16), pair(p + 24), type === 45 ? 'arc' : type === 46 ? 'chord' : 'pie');
    else if (type === 59) paint.begin();
    else if (type === 61) paint.close();
    else if (type === 62) paint.finish(true, false);
    else if (type === 63) paint.finish(true, true);
    else if (type === 64) paint.finish(false, true);
    else if (type === 67) paint.clip();
    else if (type === 84) {
      const text = p + 28;
      const count = u32(text + 8);
      const string = at + u32(text + 12);
      const words = new TextDecoder('utf-16le').decode(data.subarray(string, string + count * 2));
      const widths = u32(text + 36);
      let width = 0;
      for (let i = 0; widths && i < count; i++) width += u32(at + widths + i * 4);
      if (!(u32(text + 16) & 0x10)) paint.text(words, pair(text), width); // 0x10: glyph numbers, not letters
    } else if (type === 81) {
      if (u32(p + 44)) {
        await paint.bitmap(dib(u32(p + 40), u32(p + 44), u32(p + 48), u32(p + 52)), i32(p + 16), i32(p + 20), i32(p + 64), i32(p + 68), u32(p + 60),
          [i32(p + 24), i32(p + 28), i32(p + 32), i32(p + 36)]);
      }
    } else if (type === 76 || type === 77) {
      if (u32(p + 80)) await paint.bitmap(dib(u32(p + 76), u32(p + 80), u32(p + 84), u32(p + 88)), i32(p + 16), i32(p + 20), i32(p + 24), i32(p + 28), u32(p + 32));
      else {
        paint.save();
        paint.state.pen = null;
        paint.box(i32(p + 16), i32(p + 20), i32(p + 16) + i32(p + 24), i32(p + 20) + i32(p + 28));
        paint.restore();
      }
    }
    at += size;
  }
  return paint.drawn;
}

async function playWmf(data: Uint8Array, canvas: HTMLCanvasElement) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const i16 = (at: number) => view.getInt16(at, true);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  const placed = data.length > 22 && u32(0) === 0x9ac6cdd7;
  let at = placed ? 22 : 0;
  if (data.length < at + 18) return false;
  at += u16(at + 2) * 2;

  const ctx = canvas.getContext('2d')!;
  let origin: Point = placed ? [i16(6), i16(8)] : [0, 0];
  let extent: Point = placed ? [i16(10) - i16(6), i16(12) - i16(8)] : [canvas.width, canvas.height];
  const base = () => new DOMMatrix().scale(canvas.width / (extent[0] || 1), canvas.height / (extent[1] || 1)).translate(-origin[0], -origin[1]);
  const paint = new Painter(ctx, base);
  // Objects take the first free number
  const things: (Thing | undefined)[] = [];
  const add = (thing: Thing) => {
    const free = things.findIndex((t) => t === undefined);
    things[free < 0 ? things.length : free] = thing;
  };
  const latin = new TextDecoder('windows-1252');

  while (at + 6 <= data.length) {
    const size = u32(at) * 2;
    const type = u16(at + 4);
    if (size < 6 || at + size > data.length || !type) break;
    const p = at + 6;
    const s = paint.state;
    const yx = (o: number): Point => [i16(o + 2), i16(o)];
    const points = (o: number, n: number): Point[] => Array.from({ length: n }, (_, i) => [i16(o + i * 4), i16(o + i * 4 + 2)]);
    // bottom, right, top, left
    const rect = (o: number) => [i16(o + 6), i16(o + 4), i16(o + 2), i16(o)] as const;

    if (type === 0x020b) origin = yx(p);
    else if (type === 0x020c) extent = yx(p);
    else if (type === 0x0106) s.rule = u16(p) === 1 ? 'evenodd' : 'nonzero';
    else if (type === 0x012e) s.align = u16(p);
    else if (type === 0x0209) s.ink = colorOf(u32(p));
    else if (type === 0x02fa) add({ pen: (u16(p) & 15) === 5 ? null : { width: i16(p + 2), color: colorOf(u32(p + 6)) } });
    else if (type === 0x02fc) add({ brush: u16(p) === 1 ? null : colorOf(u32(p + 2)) });
    else if (type === 0x02fb) {
      const face = latin.decode(data.subarray(p + 18, at + size)).split('\0')[0];
      add({ font: { height: i16(p), angle: i16(p + 4), weight: i16(p + 8) || 400, italic: !!data[p + 10], face } });
    } else if (type === 0x0142 || type === 0x00f7 || type === 0x06ff || type === 0x01f9) add(null);
    else if (type === 0x012d) Object.assign(s, things[u16(p)] ?? {});
    else if (type === 0x01f0) things[u16(p)] = undefined;
    else if (type === 0x001e) paint.save();
    else if (type === 0x0127) paint.restore(i16(p));
    else if (type === 0x0214) paint.move(yx(p));
    else if (type === 0x0213) paint.lines([yx(p)], false, true);
    else if (type === 0x0324 || type === 0x0325) paint.lines(points(p + 2, u16(p)), type === 0x0324);
    else if (type === 0x0538) {
      const count = u16(p);
      let next = p + 2 + count * 2;
      paint.many(Array.from({ length: count }, (_, i) => {
        const n = u16(p + 2 + i * 2);
        const group = points(next, n);
        next += n * 4;
        return group;
      }), true);
    } else if (type === 0x041b) paint.box(...rect(p));
    else if (type === 0x061c) paint.box(...rect(p + 4), Math.abs(i16(p + 2)) / 2);
    else if (type === 0x0418) paint.oval(...rect(p));
    else if (type === 0x0817 || type === 0x081a || type === 0x0830) paint.oval(...rect(p + 8), yx(p + 4), yx(p), type === 0x0817 ? 'arc' : type === 0x081a ? 'pie' : 'chord');
    else if (type === 0x0521) {
      const length = u16(p);
      const after = p + 2 + length + (length & 1);
      paint.text(latin.decode(data.subarray(p + 2, p + 2 + length)), [i16(after + 2), i16(after)]);
    } else if (type === 0x0a32) {
      const length = u16(p + 4);
      const string = p + 8 + (u16(p + 6) & 6 ? 8 : 0);
      let width = 0;
      for (let i = string + length + (length & 1), n = 0; n < length && i + 2 <= at + size; i += 2, n++) width += i16(i);
      paint.text(latin.decode(data.subarray(string, string + length)), yx(p), width);
    } else if (type === 0x0f43) {
      await paint.bitmap(data.subarray(p + 22, at + size), i16(p + 20), i16(p + 18), i16(p + 16), i16(p + 14), u32(p), [i16(p + 12), i16(p + 10), i16(p + 8), i16(p + 6)]);
    } else if (type === 0x0b41 && size > 26) {
      await paint.bitmap(data.subarray(p + 20, at + size), i16(p + 18), i16(p + 16), i16(p + 14), i16(p + 12), u32(p), [i16(p + 10), i16(p + 8), i16(p + 6), i16(p + 4)]);
    } else if (type === 0x0940 && size > 22) {
      await paint.bitmap(data.subarray(p + 16, at + size), i16(p + 14), i16(p + 12), i16(p + 10), i16(p + 8), u32(p));
    }
    at += size;
  }
  return paint.drawn;
}

/** The picture at about twice the size it is shown at, or nothing when none of it could be drawn. */
export async function metafile(data: Uint8Array, kind: 'emf' | 'wmf', width: number, height: number) {
  if (!(width > 0 && height > 0)) return;
  const scale = Math.min(2, 1600 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  return (await (kind === 'emf' ? playEmf : playWmf)(data, canvas)) ? canvas : undefined;
}
