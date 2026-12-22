// Renders art.html to header.bmp and sidebar.bmp. Needs Edge and ffmpeg. Run from the project root.
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const edge = join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe');
const here = resolve('src-tauri/installer');
const png = join(tmpdir(), `jhalak-art-${process.pid}.png`);
execFileSync(edge, [
  '--headless', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', `--user-data-dir=${png}.profile`,
  '--window-size=400,400', `--screenshot=${png}`, pathToFileURL(join(here, 'art.html')).href,
]);
for (const [name, crop] of [['sidebar', '164:314:0:0'], ['header', '150:57:200:0']]) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', png, '-vf', `crop=${crop}`, '-pix_fmt', 'bgr24', join(here, `${name}.bmp`)]);
}
rmSync(png, { force: true });
rmSync(`${png}.profile`, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
