import {
  decodePDFRawStream, degrees, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFInvalidObject, PDFName, PDFPageLeaf, PDFRawStream, PDFRef, PDFStream, StandardFonts,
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
      content = this.cover(mark) + this.text(mark, font);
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

  private cover({ cover }: Text): string {
    if (!cover) return '';
    const [ax, ay, bx, by, cx, cy, dx, dy] = cover.quad.map(n);
    return `${op(cover.color, 'rg')} ${ax} ${ay} m ${bx} ${by} l ${dx} ${dy} l ${cx} ${cy} l h f `;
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
  root.delete(PDFName.of('Resources')); // every page has its own by now
  for (const page of pages) page.node.set(PDFName.of('Parent'), rootRef);
}

const NAME = Object.fromEntries(
  ['ActualText', 'Alt', 'CharProcs', 'Contents', 'E', 'K', 'Kids', 'P', 'Pg', 'Resources', 'Subtype', 'T'].map((key) => [key, PDFName.of(key)]),
);

/** Takes fields out of a form list once their boxes are gone. */
function pruneFields(doc: PDFDocument, fields: PDFArray) {
  for (let i = fields.size() - 1; i >= 0; i--) {
    const [ref, field] = [fields.get(i), fields.lookup(i)];
    const kids = field instanceof PDFDict ? field.lookup(NAME.Kids) : undefined;
    if (kids instanceof PDFArray) pruneFields(doc, kids);
    if (field && !(kids instanceof PDFArray && !kids.size())) continue;
    fields.remove(i);
    if (ref instanceof PDFRef) doc.context.delete(ref);
  }
}

/** Screen reader tags can repeat the text of a page. Drops the ones for pages that left. */
function pruneTags(doc: PDFDocument, keep: Set<PDFRef>) {
  const { context } = doc;
  const seen = new Set<PDFObject>();
  // Says whether a tag still has content on a page that stays, and on one that left
  const visit = (object: PDFObject | undefined, inherited?: PDFObject): { stays: boolean; left: boolean } => {
    if (!(object instanceof PDFDict)) {
      const stays = !!object && keep.has(inherited as PDFRef);
      return { stays, left: !stays };
    }
    if (seen.has(object)) return { stays: true, left: false };
    seen.add(object);
    const page = object.get(NAME.Pg) ?? inherited;
    const kids = object.lookup(NAME.K);
    if (!kids) return visit(PDFName.of('content'), page);
    const found = { stays: false, left: false };
    const add = (kid: PDFObject | undefined, raw: PDFObject | undefined) => {
      const result = visit(kid, page);
      found.stays ||= result.stays;
      found.left ||= result.left;
      if (!result.stays && raw instanceof PDFRef) context.delete(raw);
      return result.stays;
    };
    if (kids instanceof PDFArray) {
      for (let i = kids.size() - 1; i >= 0; i--) if (!add(kids.lookup(i), kids.get(i))) kids.remove(i);
    } else if (!add(kids, object.get(NAME.K))) object.delete(NAME.K);
    // Text for a tag that runs over both pages also holds the part that left
    if (found.left) for (const key of [NAME.ActualText, NAME.Alt, NAME.E]) object.delete(key);
    return found;
  };
  visit(doc.catalog.lookup(PDFName.of('StructTreeRoot')));
}

/** The names a drawing mentions, or nothing if it cannot be read. */
function namesIn(streams: (PDFObject | undefined)[]): Set<PDFName> | undefined {
  const names = new Set<PDFName>();
  for (const stream of streams) {
    if (!stream) continue;
    if (!(stream instanceof PDFRawStream)) return;
    try {
      const code = new TextDecoder('latin1').decode(decodePDFRawStream(stream).decode());
      for (const [, name] of code.matchAll(/\/([^\s\0()<>[\]{}/%]+)/g)) names.add(PDFName.of(name));
    } catch {
      return;
    }
  }
  return names;
}

/** Pages often share one list of pictures and fonts. Gives each page and drawing a list of only what it uses. */
function trimResources(doc: PDFDocument, pages: PDFPage[]) {
  const { context } = doc;
  const items = (value: PDFObject | undefined) => (value instanceof PDFArray ? value.asArray().map((v) => context.lookup(v)) : [value]);
  const glyphs = (font: PDFDict) => items(font.lookup(NAME.CharProcs)).flatMap((v) => (v instanceof PDFDict ? v.values().map((g) => context.lookup(g)) : []));
  const owners: [PDFDict, (PDFObject | undefined)[]][] = pages.map((p) => [p.node, items(p.node.lookup(NAME.Contents))]);
  for (const [, object] of context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream && object.dict.has(NAME.Resources)) owners.push([object.dict, [object]]);
    else if (object instanceof PDFDict && object.has(NAME.CharProcs) && object.has(NAME.Resources)) owners.push([object, glyphs(object)]);
  }

  for (const [owner, streams] of owners) {
    const resources = owner.lookup(NAME.Resources);
    const names = namesIn(streams);
    if (!names || !(resources instanceof PDFDict)) continue;
    const lists = resources.entries().flatMap(([kind, value]) => {
      const list = context.lookup(value);
      return list instanceof PDFDict ? [{ kind, list }] : [];
    });
    // A drawing without a list of its own uses this one. The set grows while it is walked.
    let readable = true;
    for (const name of names) {
      for (const { list } of lists) {
        const item = list.lookup(name);
        const inner = item instanceof PDFRawStream && !item.dict.has(NAME.Resources) && item.dict.get(NAME.Subtype) !== PDFName.of('Image') ? [item]
          : item instanceof PDFDict && !item.has(NAME.Resources) ? glyphs(item) : [];
        const more = namesIn(inner);
        if (!more) readable = false;
        more?.forEach((n) => names.add(n));
      }
    }
    if (!readable) continue;
    const trimmed = resources.clone(context);
    for (const { kind, list } of lists) {
      const used = list.clone(context);
      // DefaultRGB and the like apply without being named
      for (const name of list.keys()) if (!names.has(name) && !name.decodeText().startsWith('Default')) used.delete(name);
      trimmed.set(kind, used);
    }
    owner.set(NAME.Resources, trimmed);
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
 * is not enough: links, forms, tags and shared lists may still hold their content.
 */
function dropPages(doc: PDFDocument, kept: PDFPage[]) {
  const { context } = doc;
  const keep = new Set(kept.map((p) => p.ref));
  const shown = new Set(kept.flatMap((p) => p.node.Annots()?.asArray() ?? []));
  const gone = new Set<PDFRef>();
  const remove = (ref: PDFObject) => {
    if (ref instanceof PDFRef && !shown.has(ref)) context.delete(ref);
  };
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFPageLeaf) || keep.has(ref)) continue;
    object.Annots()?.asArray().forEach(remove);
    context.delete(ref);
    gone.add(ref);
  }
  // Boxes that only name their page, without the page listing them
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict && object.has(NAME.Subtype) && gone.has(object.get(NAME.P) as PDFRef)) remove(ref);
  }

  const form = doc.catalog.lookup(PDFName.of('AcroForm'));
  if (form instanceof PDFDict) {
    const fields = form.lookup(PDFName.of('Fields'));
    if (fields instanceof PDFArray) pruneFields(doc, fields);
    // An older copy of the whole form, removed pages included
    form.delete(PDFName.of('XFA'));
  }
  pruneTags(doc, keep);
  for (const [, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict) || !gone.has(object.get(NAME.Pg) as PDFRef)) continue;
    for (const key of [NAME.ActualText, NAME.Alt, NAME.E, NAME.T]) object.delete(key);
  }
  trimResources(doc, kept);
  sweep(doc);
}

/** What belongs to the whole file and not to a few of its pages: contents, attachments, scripts, page names. */
function forgetFile(doc: PDFDocument) {
  for (const key of ['Outlines', 'Names', 'Dests', 'PageLabels', 'OpenAction', 'AA', 'Threads', 'Collection', 'AF']) doc.catalog.delete(PDFName.of(key));
}

/**
 * Writes the pages in their new order, with rotation and marks, on top of the first source.
 * An `excerpt` holds a few pages of the file and nothing about the others.
 */
export async function buildPdf(sources: Source[], pages: PageRef[], unicodeFont: () => Promise<Uint8Array>, excerpt = false): Promise<Uint8Array> {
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
    if (excerpt) forgetFile(doc);
    if (others.size || pages.length < own.length) dropPages(doc, result);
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
