// Writes a marked PDF so it can be looked at in another reader
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { buildPdf } from '../src/pdf/export.ts';
const doc = await PDFDocument.create();
const f = await doc.embedFont(StandardFonts.Helvetica);
doc.addPage([400, 300]).drawText('Highlighted words here', { x: 40, y: 250, size: 20, font: f });
const at = { angle: 0 };
const marks = [
  { id: 'a', type: 'highlight', quads: [[40, 268, 160, 268, 40, 245, 160, 245]], color: '#ffd1e8' },
  { id: 'b', type: 'ink', paths: [[40, 40, 90, 90, 140, 50, 190, 80]], width: 3, color: '#2330b8' },
  { id: 'c', type: 'text', ...at, x: 40, y: 220, text: 'Typed note\nsecond line', size: 14, color: '#1b0f31' },
  { id: 'd', type: 'text', ...at, x: 220, y: 220, text: 'یہ ایک نوٹ ہے', size: 18, color: '#5b3fd1' },
  { id: 'g', type: 'text', angle: 90, x: 350, y: 60, text: 'Turned 90', size: 14, color: '#1b0f31' },
  { id: 'e', type: 'sign', ...at, x: 220, y: 140, w: 100, h: 40, color: '#2330b8', paths: [[0, 0.8, 0.2, 0.1, 0.4, 0.9, 0.7, 0.2, 1, 0.6]] },
];
await mkdir('fixtures/pdf', { recursive: true });
await writeFile('fixtures/pdf/marked.pdf', await buildPdf([{ bytes: await doc.save() }], [{ id: '0', source: 0, index: 0, turn: 0, marks }], async () => new Uint8Array(await readFile('C:/Windows/Fonts/segoeui.ttf'))));
