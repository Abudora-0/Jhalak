// Renders art.html to header.bmp and sidebar.bmp, at twice their size for sharp scaled screens.
// Needs Edge and ffmpeg. Run from the project root.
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
  '--window-size=400,400', '--force-device-scale-factor=2', `--screenshot=${png}`, pathToFileURL(join(here, 'art.html')).href,
]);
for (const [name, crop] of [['sidebar', '328:628:0:0'], ['header', '300:114:400:0']]) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', png, '-vf', `crop=${crop}`, '-pix_fmt', 'bgr24', join(here, `${name}.bmp`)]);
}
rmSync(png, { force: true });
rmSync(`${png}.profile`, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
