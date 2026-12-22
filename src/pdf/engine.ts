import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = worker;
const assets = new URL('/pdfjs/', location.href).href;

export interface OpenPdf { proxy: PDFDocumentProxy; bytes: Uint8Array; password?: string; locked: boolean; printable: boolean }

/** `ask` is called for locked files, with true when the last password was wrong. Null gives up. */
export async function openPdf(bytes: Uint8Array, ask: (wrong: boolean) => Promise<string | null>): Promise<OpenPdf> {
  let password: string | undefined;
  const task = pdfjs.getDocument({
    data: bytes.slice(), // the worker takes ownership of what it is given
    cMapUrl: `${assets}cmaps/`,
    standardFontDataUrl: `${assets}standard_fonts/`,
    wasmUrl: `${assets}wasm/`,
    iccUrl: `${assets}iccs/`,
    enableXfa: false,
  });
  const cancelled = new Promise<never>((_, reject) => {
    task.onPassword = async (update: (p: string) => void, reason: number) => {
      const answer = await ask(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
      if (answer === null) {
        reject(new Error('This PDF needs a password to open.'));
        task.destroy();
      } else {
        password = answer;
        update(answer);
      }
    };
  });
  const proxy = await Promise.race([task.promise, cancelled]);
  const allowed = await proxy.getPermissions();
  // The owner of a file can forbid changes to it
  const locked = allowed !== null && !allowed.has(pdfjs.PermissionFlag.MODIFY_CONTENTS);
  const printable = allowed === null || allowed.has(pdfjs.PermissionFlag.PRINT);
  return { proxy, bytes, password, locked, printable };
}

export { pdfjs };
