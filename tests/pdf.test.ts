import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream, StandardFonts, type PDFArray, type PDFDict } from '@cantoo/pdf-lib';
import { buildPdf } from '../src/pdf/export.ts';
import { bounds, moved, place, reorder, type Mark, type PageRef } from '../src/pdf/marks.ts';
import { entryAt, flatten, openEntries } from '../src/pdf/outline.ts';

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
