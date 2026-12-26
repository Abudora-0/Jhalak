// Collects the licences of everything shipped into src-tauri/licenses, which the installer includes.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const parts = [
  ['PDF.js', 'pdfjs-dist'], ['pdf-lib', '@cantoo/pdf-lib'], ['fontkit', '@cantoo/fontkit'], ['Svelte', 'svelte'],
  ['tauri-plugin-libmpv', 'tauri-plugin-libmpv-api'], ['Readex Pro', '@fontsource-variable/readex-pro'], ['Gloock', '@fontsource/gloock'], ['Righteous', '@fontsource/righteous'],
];
const rule = '='.repeat(72);
const out = [`Jhalak uses the parts below. Each keeps its own licence.

mpv (libmpv-2.dll) and libmpv-wrapper.dll are separate files under the GNU Lesser
General Public License 2.1 or later. You may replace either file in the "lib"
folder with your own build. The licence text is in LGPL-2.1.txt.
  mpv source:      https://github.com/mpv-player/mpv/tree/af4a2cd749
  mpv build:       https://github.com/zhongfly/mpv-winbuild
  FFmpeg source:   https://github.com/FFmpeg/FFmpeg/tree/43ba63865
  wrapper source:  https://github.com/nini22P/libmpv-wrapper/tree/v0.1.1
`];
for (const [name, pkg] of parts) {
  const dir = `node_modules/${pkg}`;
  const file = readdirSync(dir).find((f) => /^licen[sc]e/i.test(f));
  out.push(`${rule}\n${name} ${JSON.parse(readFileSync(`${dir}/package.json`)).version}\n${rule}\n\n${readFileSync(join(dir, file), 'utf8').trim()}\n`);
}

const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', 'x86_64-pc-windows-msvc'], { cwd: 'src-tauri', maxBuffer: 1 << 28 }));
out.push(`${rule}\nRust packages\n${rule}\n`);
const texts = new Map();
for (const p of meta.packages.filter((p) => p.source).sort((a, b) => a.name.localeCompare(b.name))) {
  out.push(`${p.name} ${p.version}: ${p.license ?? 'see its repository'}`);
  const dir = dirname(p.manifest_path);
  for (const f of readdirSync(dir).filter((f) => /^(licen[sc]e|copying|notice)/i.test(f))) {
    let text;
    try { text = readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n').trim(); } catch { continue; }
    texts.set(text, [...(texts.get(text) ?? []), p.name]);
  }
}
for (const [text, names] of texts) out.push(`\n${rule}\n${[...new Set(names)].join(', ')}\n${rule}\n\n${text}`);

mkdirSync('src-tauri/licenses', { recursive: true });
writeFileSync('src-tauri/licenses/THIRD-PARTY.txt', out.join('\n') + '\n');
