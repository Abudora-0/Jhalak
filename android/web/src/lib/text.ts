export interface Decoded {
  text: string;
  /** Only UTF-8 is written back, so other encodings stay read only. */
  editable: boolean;
  bom: boolean;
  newline: '\n' | '\r\n';
}

export function decode(buffer: ArrayBuffer): Decoded {
  const b = new Uint8Array(buffer, 0, Math.min(3, buffer.byteLength));
  const utf16 = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : null;
  let text: string;
  let editable = !utf16;
  if (utf16) text = new TextDecoder(utf16).decode(buffer);
  else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      text = new TextDecoder('windows-1252').decode(buffer);
      editable = false;
    }
  }
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  return { text, editable, bom: b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf, newline };
}

/** The text of the editor (lines split by "\n") as the file had it. */
export const encode = (text: string, from: Decoded) => (from.bom ? '﻿' : '') + (from.newline === '\n' ? text : text.replaceAll('\n', '\r\n'));
