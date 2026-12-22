import {
  degrees, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFInvalidObject, PDFName, PDFPageLeaf, PDFRawStream, PDFRef, PDFStream, StandardFonts,
  type PDFFont, type PDFImage, type PDFObject, type PDFPage,
} from '@cantoo/pdf-lib';
import { ASCENT, bounds, LINE, place, STROKE, textLines, type Mark, type PageRef, type Sign, type Text } from './marks.ts';

export interface Source { bytes: Uint8Array; password?: string }

const n = (v: number) => String(Math.round(v * 1000) / 1000);
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const op = (hex: string, name: 'rg' | 'RG') => `${rgb(hex).map(n).join(' ')} ${name}`;

function polyline(points: [number, number][]): string {
  const [first, ...rest] = points;
  // A single dot still needs a segment for the round cap to show
  const tail = rest.length ? rest : [first];
  return `${n(first[0])} ${n(first[1])} m ${tail.map((p) => `${n(p[0])} ${n(p[1])} l`).join(' ')} S`;
}
const pairs = (flat: number[]) => flat.flatMap((v, i) => (i % 2 ? [] : [[v, flat[i + 1]] as [number, number]]));

/** Draws one kind of mark. Returns page content operators and the resources they use. */
class Painter {
  private doc: PDFDocument;
  private unicodeFont: () => Promise<Uint8Array>;
  private fonts = new Map<string, Promise<PDFFont>>();
  private images = new Map<string, Promise<PDFImage>>();

  constructor(doc: PDFDocument, unicodeFont: () => Promise<Uint8Array>) {
    this.doc = doc;
    this.unicodeFont = unicodeFont;
  }

  private font(text: string): Promise<PDFFont> {
    // Helvetica needs no embedding but covers Western European text only
    const plain = /^[\n\x20-\x7e\xa1-\xff]*$/.test(text);
    const key = plain ? 'plain' : 'unicode';
    let font = this.fonts.get(key);
    if (!font) {
      font = plain ? this.doc.embedFont(StandardFonts.Helvetica) : this.embedUnicode();
      this.fonts.set(key, font);
    }
    return font;
  }
  private async embedUnicode(): Promise<PDFFont> {
    const { default: fontkit } = await import('@cantoo/fontkit');
    this.doc.registerFontkit(fontkit);
    return this.doc.embedFont(await this.unicodeFont(), { subset: true });
  }

  private image(url: string): Promise<PDFImage> {
    let image = this.images.get(url);
    if (!image) {
      image = url.startsWith('data:image/png') ? this.doc.embedPng(url) : this.doc.embedJpg(url);
      this.images.set(url, image);
    }
    return image;
  }

  async add(page: PDFPage, mark: Mark) {
    const { context } = this.doc;
    const resources: Record<string, unknown> = {};
    const extra: Record<string, unknown> = {};
    let content: string;
    let box: [number, number, number, number];

    if (mark.type === 'highlight') {
      box = bounds(mark);
      resources.ExtGState = { G: { BM: 'Multiply' } };
      const areas = mark.quads.map(([ax, ay, bx, by, cx, cy, dx, dy]) =>
        `${n(ax)} ${n(ay)} m ${n(bx)} ${n(by)} l ${n(dx)} ${n(dy)} l ${n(cx)} ${n(cy)} l h f`);
      content = `/G gs ${op(mark.color, 'rg')} ${areas.join(' ')}`;
      Object.assign(extra, { Subtype: 'Highlight', QuadPoints: mark.quads.flat(), C: rgb(mark.color) });
    } else if (mark.type === 'ink') {
      box = bounds(mark);
      content = `1 J 1 j ${n(mark.width)} w ${op(mark.color, 'RG')} ${mark.paths.map((p) => polyline(pairs(p))).join(' ')}`;
      Object.assign(extra, { Subtype: 'Ink', InkList: mark.paths, C: rgb(mark.color), BS: { W: mark.width } });
    } else if (mark.type === 'text') {
      const font = await this.font(mark.text);
      box = bounds(mark, Math.max(...textLines(mark).map((l) => font.widthOfTextAtSize(l, mark.size))));
      resources.Font = { F: font.ref };
      content = this.text(mark, font);
      Object.assign(extra, {
        Subtype: 'FreeText',
        Contents: PDFHexString.fromText(mark.text),
        DA: PDFHexString.fromText(`/Helv ${n(mark.size)} Tf ${op(mark.color, 'rg')}`),
      });
    } else {
      box = bounds(mark);
      if (mark.image) {
        const image = await this.image(mark.image);
        resources.XObject = { I: image.ref };
        content = this.picture(mark);
      } else {
        const strokes = (mark.paths ?? []).map((p) => polyline(pairs(p).map(([u, v]) => place(mark, u * mark.w, v * mark.h))));
        content = `1 J 1 j ${n(mark.w * STROKE)} w ${op(mark.color, 'RG')} ${strokes.join(' ')}`;
      }
      Object.assign(extra, { Subtype: 'Stamp', Contents: PDFHexString.fromText('Signature') });
    }

    if (!box.every(Number.isFinite)) throw new Error('A mark has no valid position');
    // The drawing uses page coordinates and its box equals the annotation's, so nothing is scaled
    const drawing = context.flateStream(content, {
      Type: 'XObject', Subtype: 'Form', BBox: box, Resources: resources as never,
    });
    const annotation = context.obj({
      Type: 'Annot', Rect: box, F: 4, P: page.ref, AP: { N: context.register(drawing) }, ...extra,
    } as never) as unknown as PDFDict;
    page.node.addAnnot(context.register(annotation));
  }

  private text(m: Text, font: PDFFont): string {
    const a = (m.angle * Math.PI) / 180;
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    const rows = textLines(m).map((line, i) => {
      const [x, y] = place(m, 0, m.size * (ASCENT + i * LINE));
      return `${[cos, sin, -sin, cos, x, y].map(n).join(' ')} Tm ${font.encodeText(line)} Tj`;
    });
    return `BT /F ${n(m.size)} Tf ${op(m.color, 'rg')} ${rows.join(' ')} ET`;
  }

  private picture(m: Sign): string {
    const a = (m.angle * Math.PI) / 180;
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    const [x, y] = place(m, 0, m.h);
    return `q ${[m.w * cos, m.w * sin, -m.h * sin, m.h * cos, x, y].map(n).join(' ')} cm /I Do Q`;
  }
}

/** What pdf-lib could not read, as it stands in the file. */
function rawText(object: PDFInvalidObject): string {
  const raw = new Uint8Array(object.sizeInBytes());
  object.copyBytesInto(raw, 0);
  return new TextDecoder('latin1').decode(raw);
}

async function load({ bytes, password = '' }: Source): Promise<PDFDocument> {
  // An empty password opens files that have only an owner password
  const doc = await PDFDocument.load(bytes, { password, updateMetadata: false });
  // pdf-lib carries the file's old index along. It is replaced on save, and may still say "encrypted".
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    let type = '';
    if (object instanceof PDFRawStream) type = String(object.dict.get(PDFName.of('Type')));
    else if (object instanceof PDFInvalidObject && /\/Type\s*\/XRef\b/.test(rawText(object).slice(0, 2000))) type = '/XRef';
    if (type === '/XRef' || type === '/ObjStm') doc.context.delete(ref);
  }
  return doc;
}

/** Pages may take their size or fonts from a parent node, which they lose when they move. */
function keepInherited(page: PDFPage) {
  for (const key of PDFPageLeaf.InheritableEntries) {
    const name = PDFName.of(key);
    if (!page.node.has(name)) {
      const value = page.node.getInheritableAttribute(name);
      if (value) page.node.set(name, value);
    }
  }
}

/** Replaces the page tree with one flat list. Removing and inserting one by one breaks pdf-lib's page counts. */
function setPages(doc: PDFDocument, pages: PDFPage[]) {
  const root = doc.catalog.Pages();
  const rootRef = doc.catalog.get(PDFName.of('Pages')) as PDFRef;
  root.set(PDFName.of('Kids'), doc.context.obj(pages.map((p) => p.ref)));
  root.set(PDFName.of('Count'), doc.context.obj(pages.length));
  for (const page of pages) page.node.set(PDFName.of('Parent'), rootRef);
}

/** Takes fields out of a form list once their boxes are gone. */
function pruneFields(doc: PDFDocument, fields: PDFArray) {
  for (let i = fields.size() - 1; i >= 0; i--) {
    const field = fields.lookup(i);
    const kids = field instanceof PDFDict ? field.lookup(PDFName.of('Kids')) : undefined;
    if (kids instanceof PDFArray) pruneFields(doc, kids);
    if (!field || (kids instanceof PDFArray && !kids.size())) fields.remove(i);
  }
}

/** Deletes everything that can no longer be reached from the start of the file. */
function sweep(doc: PDFDocument) {
  const { context } = doc;
  const { Root, Info, Encrypt } = context.trailerInfo;
  const used = new Set<PDFRef>();
  const todo: (PDFObject | undefined)[] = [Root, Info, Encrypt];
  while (todo.length) {
    const object = todo.pop();
    if (object instanceof PDFRef) {
      if (used.has(object)) continue;
      used.add(object);
      todo.push(context.lookup(object));
    } else if (object instanceof PDFDict) todo.push(...object.values());
    else if (object instanceof PDFArray) todo.push(...object.asArray());
    else if (object instanceof PDFStream) todo.push(object.dict);
    else if (object instanceof PDFInvalidObject) {
      for (const [, number, generation] of rawText(object).matchAll(/(\d+)\s+(\d+)\s+R\b/g)) todo.push(PDFRef.of(+number, +generation));
    }
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!used.has(ref)) context.delete(ref);
}

/**
 * Pages that are not in the list any more leave the file for good. Taking them out of the page tree
 * is not enough: links and forms may still point to them, and their content could be recovered.
 */
function dropPages(doc: PDFDocument, kept: PDFPage[]) {
  const { context } = doc;
  const keep = new Set(kept.map((p) => p.ref));
  const gone = new Set<PDFRef>();
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFPageLeaf) || keep.has(ref)) continue;
    for (const annotation of object.Annots()?.asArray() ?? []) if (annotation instanceof PDFRef) context.delete(annotation);
    context.delete(ref);
    gone.add(ref);
  }
  if (!gone.size) return;

  const form = doc.catalog.lookup(PDFName.of('AcroForm'));
  const fields = form instanceof PDFDict ? form.lookup(PDFName.of('Fields')) : undefined;
  if (fields instanceof PDFArray) pruneFields(doc, fields);
  // Screen reader tags can repeat the text of a page
  for (const [, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict) || !gone.has(object.get(PDFName.of('Pg')) as PDFRef)) continue;
    for (const key of ['ActualText', 'Alt', 'E', 'T']) object.delete(PDFName.of(key));
  }
  sweep(doc);
}

/** Writes the pages in their new order, with rotation and marks, on top of the first source. */
export async function buildPdf(sources: Source[], pages: PageRef[], unicodeFont: () => Promise<Uint8Array>): Promise<Uint8Array> {
  const doc = await load(sources[0]);
  const own = doc.getPages();
  const untouched = pages.length === own.length && pages.every((p, i) => p.source === 0 && p.index === i);

  let result = own;
  if (!untouched) {
    own.forEach(keepInherited);
    const others = new Map<number, Map<number, PDFPage>>();
    for (const s of new Set(pages.map((p) => p.source))) {
      if (s === 0) continue;
      const wanted = pages.filter((p) => p.source === s).map((p) => p.index);
      const copies = await doc.copyPages(await load(sources[s]), wanted);
      others.set(s, new Map(wanted.map((index, i) => [index, copies[i]])));
    }
    result = pages.map((p) => (p.source === 0 ? own[p.index] : others.get(p.source)!.get(p.index)!));
    setPages(doc, result);
    dropPages(doc, result);
  }

  const painter = new Painter(doc, unicodeFont);
  for (const [i, ref] of pages.entries()) {
    const page = result[i];
    if (ref.turn % 360) page.setRotation(degrees((((page.getRotation().angle + ref.turn) % 360) + 360) % 360));
    for (const mark of ref.marks) await painter.add(page, mark);
  }
  // Loading removes the lock, so a file that had a password gets the same one back
  const { password } = sources[0];
  if (password) await doc.encrypt({ userPassword: password, ownerPassword: password });
  return doc.save();
}
