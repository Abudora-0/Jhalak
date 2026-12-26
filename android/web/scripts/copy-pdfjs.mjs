// PDF.js reads these at run time, so they ship beside the page. Its script engine is left out on purpose.
import { cp, mkdir, rm } from 'node:fs/promises';
const from = 'node_modules/pdfjs-dist/';
const to = 'public/pdfjs/';
await rm(to, { recursive: true, force: true });
await mkdir(to, { recursive: true });
for (const dir of ['cmaps', 'standard_fonts', 'iccs', 'wasm']) {
  await cp(from + dir, to + dir, { recursive: true, filter: (p) => !/quickjs|QUICKJS/.test(p) });
}
