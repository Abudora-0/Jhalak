import type { PDFDocumentProxy } from 'pdfjs-dist';

const DPI = 200;
const MAX_PIXELS = 24e6;

/** A PNG of one page as it is on screen. */
export async function drawPicture(doc: PDFDocumentProxy, n: number): Promise<Blob> {
  const page = await doc.getPage(n);
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(DPI / 72, Math.sqrt(MAX_PIXELS / (size.width * size.height))) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport, intent: 'print' }).promise;
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) throw new Error('The page could not be drawn.');
  return blob;
}

/** Draws every page for paper, wide ones on their side. Stops and returns null once `stopped` says so. */
export async function drawSheets(doc: PDFDocumentProxy, onpage: (n: number) => void, stopped: () => boolean): Promise<string[] | null> {
  const sheets: string[] = [];
  const drop = () => { sheets.forEach((url) => URL.revokeObjectURL(url)); return null; };
  const canvas = document.createElement('canvas');
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      if (stopped()) return drop();
      onpage(n);
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const rotation = size.width > size.height ? (size.rotation + 90) % 360 : size.rotation;
      const viewport = page.getViewport({ rotation, scale: Math.min(DPI / 72, Math.sqrt(MAX_PIXELS / (size.width * size.height))) });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport, intent: 'print' }).promise;
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.95));
      if (!blob) throw new Error(`Page ${n} could not be drawn.`);
      sheets.push(URL.createObjectURL(blob));
      page.cleanup();
    }
    return sheets;
  } catch (e) {
    drop();
    throw e;
  }
}
