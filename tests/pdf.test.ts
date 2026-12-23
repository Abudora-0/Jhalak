import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream, PDFString, StandardFonts, type PDFArray, type PDFDict } from '@cantoo/pdf-lib';
import { buildPdf } from '../src/pdf/export.ts';
import { bounds, moved, place, reorder, type Mark, type PageRef } from '../src/pdf/marks.ts';
import { entryAt, flatten, openEntries } from '../src/pdf/outline.ts';
import { parsePages } from '../src/pdf/ranges.ts';
import { mergeBoxes } from '../src/pdf/rects.ts';

const segoe = async () => new Uint8Array(await readFile('C:/Windows/Fonts/segoeui.ttf'));

/** A PDF whose page widths identify the pages. */
async function sample(widths: number[], form = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  widths.forEach((w) => doc.addPage([w, 400]).drawText(`Width ${w}`, { x: 20, y: 300, size: 20, font }));
  if (form) {
    const field = doc.getForm().createTextField('name');
    field.setText('Ayesha');
    field.addToPage(doc.getPage(1), { x: 20, y: 100, width: 100, height: 20 });
  }
  return doc.save();
}
const refs = (order: [number, number][], marks: Mark[] = [], turn = 0): PageRef[] =>
  order.map(([source, index], i) => ({ id: String(i), source, index, turn, marks: i === 0 ? marks : [] }));
const widths = (doc: PDFDocument) => doc.getPages().map((p) => p.getWidth());

test('reorders pages in place and keeps the form', async () => {
  const bytes = await sample([100, 200, 300], true);
  const out = await PDFDocument.load(await buildPdf([{ bytes }], refs([[0, 2], [0, 0], [0, 1]]), segoe));
  assert.deepEqual(widths(out), [300, 100, 200]);
  assert.equal(out.getForm().getTextField('name').getText(), 'Ayesha');
});

test('merges pages from other files at any position', async () => {
  const [a, b] = [await sample([100, 200]), await sample([500, 600])];
  const out = await PDFDocument.load(await buildPdf([{ bytes: a }, { bytes: b }], refs([[0, 0], [1, 1], [0, 1], [1, 0]]), segoe));
  assert.deepEqual(widths(out), [100, 600, 200, 500]);
});

test('rotation adds to what the page already has', async () => {
  const doc = await PDFDocument.load(await sample([100]));
  const { degrees } = await import('@cantoo/pdf-lib');
  doc.getPage(0).setRotation(degrees(270));
  const out = await PDFDocument.load(await buildPdf([{ bytes: await doc.save() }], refs([[0, 0]], [], 180), segoe));
  assert.equal(out.getPage(0).getRotation().angle, 90);
});

test('every mark becomes an annotation with its own drawing', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const at = { x: 50, y: 300, angle: 0 };
  const marks: Mark[] = [
    { id: 'a', type: 'highlight', quads: [[20, 320, 120, 320, 20, 300, 120, 300]], color: '#ffd1e8' },
    { id: 'b', type: 'ink', paths: [[10, 10, 50, 60, 90, 20], [5, 5]], width: 2, color: '#2330b8' },
    { id: 'c', type: 'text', ...at, text: 'Hello (world)\nline two', size: 14, color: '#1b0f31' },
    { id: 'd', type: 'text', ...at, angle: 90, text: 'سلام دنیا', size: 14, color: '#1b0f31' },
    { id: 'e', type: 'sign', ...at, w: 80, h: 30, color: '#2330b8', paths: [[0, 0, 1, 1]] },
    { id: 'f', type: 'sign', ...at, w: 80, h: 30, color: '#2330b8', image: png },
  ];
  const out = await PDFDocument.load(await buildPdf([{ bytes: await sample([200]) }], refs([[0, 0]], marks), segoe));
  const annots = out.getPage(0).node.Annots() as PDFArray;
  const kinds = annots.asArray().map((_, i) => {
    const dict = annots.lookup(i) as PDFDict;
    assert.ok((dict.lookup(PDFName.of('AP')) as PDFDict).lookup(PDFName.of('N')));
    return String(dict.get(PDFName.of('Subtype')));
  });
  assert.deepEqual(kinds, ['/Highlight', '/Ink', '/FreeText', '/FreeText', '/Stamp', '/Stamp']);
});

test('saving twice from the same source does not double the marks', async () => {
  const bytes = await sample([200]);
  const pages = refs([[0, 0]], [{ id: 'a', type: 'ink', paths: [[1, 1, 9, 9]], width: 1, color: '#000000' }]);
  await buildPdf([{ bytes }], pages, segoe);
  const out = await PDFDocument.load(await buildPdf([{ bytes }], pages, segoe));
  assert.equal((out.getPage(0).node.Annots() as PDFArray).size(), 1);
});

test('placed boxes follow the page angle', () => {
  const box = { id: '', x: 100, y: 100, angle: 90 };
  const [x, y] = place(box, 10, 0);
  assert.ok(Math.abs(x - 100) < 1e-9 && Math.abs(y - 110) < 1e-9);
  const b = bounds({ ...box, type: 'sign', w: 40, h: 20, color: '#000000' });
  assert.deepEqual(b.map(Math.round), [100, 100, 120, 140]);
});

test('moving shifts every point', () => {
  const m = moved({ id: '', type: 'ink', paths: [[1, 2, 3, 4]], width: 1, color: '' }, 10, -1);
  assert.deepEqual(m.paths, [[11, 1, 13, 3]]);
});

test('reorder drops before the target', () => {
  const list = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const ids = (l: { id: string }[]) => l.map((x) => x.id).join('');
  assert.equal(ids(reorder(list, 'a', 4)), 'bcda');
  assert.equal(ids(reorder(list, 'd', 0)), 'dabc');
  assert.equal(ids(reorder(list, 'b', 2)), 'abcd');
  assert.equal(ids(reorder(list, 'x', 2)), 'abcd');
});

test('a locked file keeps its password', async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  await doc.encrypt({ userPassword: 'open', ownerPassword: 'owner' });
  const bytes = await doc.save();
  const mark = { id: 'a', type: 'ink' as const, paths: [[10, 10, 50, 50]], width: 2, color: '#112233' };
  const out = await buildPdf([{ bytes, password: 'open' }], [{ id: '1', source: 0, index: 0, turn: 0, marks: [mark] }], async () => new Uint8Array());
  await assert.rejects(PDFDocument.load(out));
  const again = await PDFDocument.load(out, { password: 'open' });
  assert.equal(again.getPage(0).node.Annots()?.size(), 1);
});

test('a file with an owner password only can be saved', async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  await doc.encrypt({ ownerPassword: 'owner', userPassword: '' });
  const out = await buildPdf([{ bytes: await doc.save() }], [{ id: '1', source: 0, index: 0, turn: 90, marks: [] }], async () => new Uint8Array());
  assert.equal((await PDFDocument.load(out)).getPage(0).getRotation().angle, 90);
});

/** Everything readable in a file: its streams unpacked, and its other objects as text. */
async function contents(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  return doc.context.enumerateIndirectObjects()
    .map(([, o]) => (o instanceof PDFRawStream ? new TextDecoder('latin1').decode(decodePDFRawStream(o).decode()) : String(o))).join('\n');
}
const hex = (s: string) => Buffer.from(s, 'latin1').toString('hex').toUpperCase();

test('a removed page leaves nothing behind', async () => {
  // Page 2 holds the form, and page 1 links to it
  const doc = await PDFDocument.load(await sample([100, 200, 300], true));
  doc.getPage(0).node.addAnnot(doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest: [doc.getPage(1).ref, PDFName.of('Fit')],
  })));
  const bytes = await doc.save();
  assert.ok((await contents(bytes)).includes(hex('Width 200')));

  const saved = await buildPdf([{ bytes }], refs([[0, 0], [0, 2]]), segoe);
  const out = await PDFDocument.load(saved);
  assert.deepEqual(widths(out), [100, 300]);
  assert.equal(out.getForm().getFields().length, 0);
  const text = await contents(saved);
  assert.ok(!text.includes(hex('Width 200')) && !text.includes('Ayesha') && !text.includes(hex('Ayesha')));
  assert.ok(text.includes(hex('Width 100')) && text.includes(hex('Width 300')));
});

/** Two pages that share everything files tend to share. What only page 2 uses is called "secret". */
async function shared(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const { context } = doc;
  const name = PDFName.of.bind(PDFName);
  const text = (value: string) => PDFString.of(value);
  const form = (value: string, dict = {}) => context.register(context.stream(`(${value}) Tj`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9], ...dict }));
  const [one, two] = [doc.addPage([100, 400]), doc.addPage([200, 400])];

  const resources = context.register(context.obj({}));
  const nested = form('kept nested');
  const outer = form('kept outer) Tj /Nested Do (', { Resources: resources });
  const loose = form('kept loose) Tj /Inner Do (');
  context.assign(resources, context.obj({
    XObject: { 'A#20b': outer, Nested: nested, Loose: loose, Inner: form('kept inner'),
      Hidden: form('secret picture) Tj /Deeper Do ('), Deeper: form('secret drawing') },
    Properties: { Tag: { ActualText: text('secret property') } },
    ColorSpace: { DefaultRGB: [name('CalRGB'), { WhitePoint: [1, 1, 1] }] },
  }));
  doc.catalog.Pages().set(name('Resources'), resources);
  for (const page of [one, two]) page.node.delete(name('Resources'));
  one.node.set(name('Contents'), context.register(context.flateStream('/A#20b Do /Loose Do')));
  two.node.set(name('Contents'), context.register(context.flateStream('/Hidden Do /Span /Tag BDC (secret text) Tj EMC')));

  // Tags name their page on the element, on the piece of content, or not at all
  const tag = (dict: object) => context.register(context.obj({ Type: 'StructElem', S: 'P', ...dict } as never));
  const marked = (page: typeof one) => ({ Type: 'MCR', Pg: page.ref, MCID: 0 });
  const dead = tag({ ActualText: text('secret tag'), K: [marked(two)] });
  const table = tag({ A: { O: 'Table', Summary: text('secret summary') }, Pg: two.ref, K: [0] });
  const parent = tag({ Alt: text('secret parent'), K: [{ S: 'Span', ActualText: text('secret direct'), Pg: two.ref, K: 1 }] });
  const both = tag({ ActualText: text('secret half'), T: text('kept title'), K: [marked(one), marked(two)] });
  const live = tag({ ActualText: text('kept tag'), Pg: one.ref, K: 0 });
  doc.catalog.set(name('StructTreeRoot'), context.register(context.obj({
    Type: 'StructTreeRoot', K: [dead, table, parent, both, live], ParentTree: { Nums: [0, [live, both], 1, [dead, table, both]] },
  })));

  // A calculated field, a box that its page does not list, and the older form data next to them
  const box = { Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 9, 9] };
  const boxes = [one, two, two].map((page) => context.register(context.obj({ ...box, P: page.ref })));
  const [keptField, field, stray] = boxes.map((kid, i) => context.register(context.obj({ FT: 'Tx', T: text(`f${i}`), V: text(i ? 'secret value' : 'kept value'), Kids: [kid] })));
  one.node.set(name('Annots'), context.obj([boxes[0]]));
  two.node.set(name('Annots'), context.obj([boxes[1]]));
  doc.catalog.set(name('AcroForm'), context.obj({
    Fields: [keptField, field, stray], CO: [field, keptField], XFA: context.register(context.flateStream('<xfa>secret data</xfa>')),
  }));
  return doc.save();
}
const secrets = async (bytes: Uint8Array) => [...new Set((await contents(bytes)).match(/secret \w+/g))];
const kept = async (bytes: Uint8Array) => [...new Set((await contents(bytes)).match(/kept \w+/g))].sort();

test('a removed page leaves nothing in what the pages share', async () => {
  const bytes = await shared();
  assert.equal((await secrets(bytes)).length, 11);
  const all = await kept(bytes);
  const saved = await buildPdf([{ bytes }], refs([[0, 0]]), segoe);
  assert.deepEqual(await secrets(saved), []);
  assert.deepEqual(await kept(saved), all);
  assert.ok((await contents(saved)).includes('DefaultRGB'));
});

test('a page left out of a merged file leaves nothing either', async () => {
  const saved = await buildPdf([{ bytes: await sample([300]) }, { bytes: await shared() }], refs([[0, 0], [1, 0]]), segoe);
  assert.deepEqual(await secrets(saved), []);
  assert.deepEqual(await kept(saved), ['kept inner', 'kept loose', 'kept nested', 'kept outer']);
});

test('moving pages keeps everything', async () => {
  const bytes = await shared();
  const saved = await buildPdf([{ bytes }], refs([[0, 1], [0, 0]]), segoe);
  assert.equal((await secrets(saved)).length, 11);
});

test('removing one page keeps the form on another', async () => {
  const bytes = await sample([100, 200, 300], true);
  const out = await PDFDocument.load(await buildPdf([{ bytes }], refs([[0, 1], [0, 2]]), segoe));
  assert.deepEqual(widths(out), [200, 300]);
  assert.equal(out.getForm().getTextField('name').getText(), 'Ayesha');
});

test('a merged page does not bring the pages it links to', async () => {
  const other = await PDFDocument.load(await sample([500, 600]));
  other.getPage(0).node.addAnnot(other.context.register(other.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest: [other.getPage(1).ref, PDFName.of('Fit')],
  })));
  const saved = await buildPdf([{ bytes: await sample([100]) }, { bytes: await other.save() }], refs([[0, 0], [1, 0]]), segoe);
  assert.deepEqual(widths(await PDFDocument.load(saved)), [100, 500]);
  assert.ok(!(await contents(saved)).includes(hex('Width 600')));
});

test('contents open and close', () => {
  const item = (title: string, items: object[] = [], count?: number) => ({ title, dest: null, url: null, count, items });
  const list = flatten([item('One', [item('1.1', [item('1.1.1')]), item('1.2')]), item(' ', [item('2.1')], -1)] as never);
  assert.deepEqual(list.map((e) => [e.title, e.depth, e.parent]), [['One', 0, -1], ['1.1', 1, 0], ['1.1.1', 2, 1], ['1.2', 1, 0], ['Untitled', 0, -1], ['2.1', 1, 4]]);
  assert.deepEqual(list.map((e) => e.closed), [false, false, false, false, true, false]);
  assert.deepEqual(openEntries(list, new Set([1, 4])), [0, 1, 3, 4]);
  assert.deepEqual(openEntries(list, new Set([0])), [0, 4, 5]);
});

test('the current entry is the last one that has started', () => {
  assert.equal(entryAt([0, 2, 2, undefined, 7], 1), 0);
  assert.equal(entryAt([0, 2, 2, undefined, 7], 5), 2);
  assert.equal(entryAt([3, -1], 1), -1);
});

test('an excerpt says nothing about the rest of the file', async () => {
  const doc = await PDFDocument.load(await sample([100, 200, 300]));
  const { context } = doc;
  const root = context.nextRef();
  const entry = context.register(context.obj({ Title: PDFString.of('secret chapter'), Parent: root, Dest: [doc.getPage(2).ref, 'Fit'] }));
  context.assign(root, context.obj({ Type: 'Outlines', First: entry, Last: entry, Count: 1 }));
  doc.catalog.set(PDFName.of('Outlines'), root);
  await doc.attach(new TextEncoder().encode('secret notes'), 'secret notes.txt');
  const bytes = await doc.save();

  const part = await buildPdf([{ bytes }], refs([[0, 1]]), segoe, true);
  const out = await PDFDocument.load(part);
  assert.deepEqual(widths(out), [200]);
  assert.deepEqual(await secrets(part), []);
  for (const key of ['Outlines', 'Names']) assert.equal(out.catalog.has(PDFName.of(key)), false, key);
  // Saving the whole file keeps them
  assert.ok((await PDFDocument.load(await buildPdf([{ bytes }], refs([[0, 0], [0, 1]]), segoe))).catalog.has(PDFName.of('Outlines')));
});

test('page ranges', () => {
  assert.deepEqual(parsePages('2-4, 7', 9), [1, 2, 3, 6]);
  assert.deepEqual(parsePages(' 3 ', 9), [2]);
  assert.deepEqual(parsePages('5 - 3;1 9', 9), [4, 3, 2, 0, 8]);
  assert.deepEqual(parsePages('2,2,1-3', 9), [1, 0, 2]);
  for (const bad of ['', ' , ', '0', '10', '1-10', 'two', '1-', '-3', '1-2-3', '1.5']) assert.equal(parsePages(bad, 9), null, bad);
});

test('highlights on a sideways page follow its lines', () => {
  // Two lines that run up the screen, side by side
  const lines = [{ left: 100, right: 112, top: 50, bottom: 300 }, { left: 118, right: 130, top: 50, bottom: 300 }];
  assert.deepEqual(mergeBoxes(lines), lines);
});
