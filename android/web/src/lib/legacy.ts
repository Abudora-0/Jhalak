// Text out of the old binary Office formats. Layout and pictures are left behind.
import * as XLSX from 'xlsx';

type Container = ReturnType<typeof XLSX.CFB.read>;

function stream(file: Container, name: string): Uint8Array | null {
  const entry = XLSX.CFB.find(file, name);
  return entry?.content ? Uint8Array.from(entry.content as ArrayLike<number>) : null;
}

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** Word 97 to 2003, following [MS-DOC]: the piece table says where the text lies. */
function wordText(file: Container): string[] {
  const main = stream(file, 'WordDocument');
  if (!main || view(main).getUint16(0, true) !== 0xa5ec) throw new Error('This is not a Word 97 to 2003 document.');
  const fib = view(main);
  const flags = fib.getUint16(0x0a, true);
  if (flags & 0x0100) throw new Error('This document is protected with a password.');
  const table = stream(file, flags & 0x0200 ? '1Table' : '0Table');
  if (!table) throw new Error('This document is damaged.');

  const clx = table.subarray(fib.getUint32(0x01a2, true), fib.getUint32(0x01a2, true) + fib.getUint32(0x01a6, true));
  const c = view(clx);
  let at = 0;
  while (clx[at] === 1) at += 3 + c.getUint16(at + 1, true); // formatting runs come first
  if (clx[at] !== 2) throw new Error('This document is damaged.');
  const size = c.getUint32(at + 1, true);
  const plc = at + 5;
  const pieces = (size - 4) / 12;

  const latin = new TextDecoder('windows-1252');
  const wide = new TextDecoder('utf-16le');
  let text = '';
  let wanted = fib.getUint32(0x4c, true); // the body, without headers and footnotes
  for (let i = 0; i < pieces && wanted > 0; i++) {
    const length = Math.min(c.getUint32(plc + 4 * (i + 1), true) - c.getUint32(plc + 4 * i, true), wanted);
    const fc = c.getUint32(plc + 4 * (pieces + 1) + 8 * i + 2, true);
    const offset = fc & 0x3fffffff;
    text += fc & 0x40000000 ? latin.decode(main.subarray(offset / 2, offset / 2 + length)) : wide.decode(main.subarray(offset, offset + 2 * length));
    wanted -= length;
  }

  return text
    .replace(/\x13[^\x13\x14\x15]*\x14?/g, '') // field codes, their results stay
    .replace(/\x07/g, '\t')
    .replace(/[\x0b\x0c]/g, '\n')
    .replace(/[\x00-\x08\x0e-\x1f]/g, '')
    .split('\r')
    .map((line) => line.trimEnd());
}

export interface Slide { lines: string[] }

/** PowerPoint 97 to 2003, following [MS-PPT]: text sits in two kinds of records. */
function slideText(file: Container): Slide[] {
  const main = stream(file, 'PowerPoint Document');
  if (!main) throw new Error('This is not a PowerPoint 97 to 2003 file.');
  const data = view(main);
  const wide = new TextDecoder('utf-16le');

  const listed: Slide[] = []; // titles and bodies, from the outline
  const drawn: Slide[] = []; // other text boxes, from each slide's drawing

  function walk(from: number, to: number, into: Slide | null, outline: boolean) {
    let at = from;
    while (at + 8 <= to) {
      const version = data.getUint16(at, true) & 0x0f;
      const instance = data.getUint16(at, true) >> 4;
      const type = data.getUint16(at + 2, true);
      const length = data.getUint32(at + 4, true);
      const end = Math.min(at + 8 + length, to);
      if (type === 0x0ff0) {
        if (instance === 0) walk(at + 8, end, null, true); // the slides, not masters or notes
      } else if (type === 0x03ee) {
        const slide = { lines: [] };
        drawn.push(slide);
        walk(at + 8, end, slide, false);
      } else if (type === 0x03f8 || type === 0x03f0) {
        // masters and notes pages
      } else if (version === 0x0f) walk(at + 8, end, into, outline);
      else if (outline && type === 0x03f3) listed.push({ lines: [] });
      else if (type === 0x0fa0 || type === 0x0fa8) {
        const bytes = main!.subarray(at + 8, end);
        const text = type === 0x0fa0 ? wide.decode(bytes) : Array.from(bytes, (b) => String.fromCharCode(b)).join('');
        const lines = text.split(/[\r\x0b]/).filter((l) => l.trim());
        (outline ? listed.at(-1) : into)?.lines.push(...lines);
      }
      at += 8 + length;
    }
  }
  walk(0, main.length, null, false);

  const count = Math.max(listed.length, drawn.length);
  return Array.from({ length: count }, (_, i) => ({ lines: [...new Set([...(listed[i]?.lines ?? []), ...(drawn[i]?.lines ?? [])])] }));
}

export function legacyText(bytes: ArrayBuffer, kind: 'doc' | 'ppt'): Slide[] {
  const head = new Uint8Array(bytes, 0, Math.min(5, bytes.byteLength));
  // Rich Text is often saved with a .doc name
  if (String.fromCharCode(...head) === '{\\rtf') throw new Error('This is a Rich Text file with a .doc name. Jhalak cannot show it yet.');
  const file = XLSX.CFB.read(new Uint8Array(bytes), { type: 'array' });
  return kind === 'doc' ? [{ lines: wordText(file) }] : slideText(file);
}
