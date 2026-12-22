// Makes the sample files the tests open. Needs ffmpeg on the PATH.
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ffmpeg = (...args) => run('ffmpeg', ['-v', 'error', '-y', ...args]);
const [video, images] = ['fixtures/video', 'fixtures/images'];
mkdirSync(video, { recursive: true });
mkdirSync(images, { recursive: true });

writeFileSync(`${video}/subs.srt`, '1\n00:00:00,500 --> 00:00:20,000\nEmbedded subtitle line one\n\n2\n00:00:20,500 --> 00:00:58,000\nEmbedded subtitle line two\n');
writeFileSync(`${video}/chapters.txt`, ';FFMETADATA1\n' + ['Opening', 'Middle', 'End'].map((t, i) =>
  `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${i * 20000}\nEND=${(i + 1) * 20000}\ntitle=${t}\n`).join(''));
writeFileSync(`${images}/broken.png`, 'not an image');
writeFileSync(`${images}/script.svg`, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><script>window.pwned = true; top.pwned = true;</script>'
  + '<rect width="400" height="300" fill="#7cf0c4" onload="window.pwned = true"/><circle cx="200" cy="150" r="90" fill="#5b3fd1"/></svg>\n');

const still = (filter, out) => ffmpeg('-f', 'lavfi', '-i', filter, '-frames:v', '1', `${images}/${out}`);
await Promise.all([
  ...[1, 2, 3].map((n) => still(`gradients=s=4000x2250:n=3:seed=${n}:c0=0x35cfa6:c1=0xffd9e8:c2=0x5b3fd1`, `IMG_204${n}.jpg`)),
  still('testsrc2=s=900x1600', 'portrait.png'),
  still('testsrc2=s=480x480', 'small.bmp'),
  still('testsrc2=s=1200x800', 'pic.webp'),
  still('color=red@0.5:s=300x200,format=rgba', 'alpha.png'),
  ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=10:d=2', `${images}/anim.gif`),
]);

await ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=12', '-f', 'lavfi', '-i', 'sine=440:d=12',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', `${video}/02 short.mp4`);
await ffmpeg('-f', 'lavfi', '-i', 'mandelbrot=s=1280x544:r=24', '-t', '6', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', `${video}/10 wide.webm`);

// Intel's encoder takes seconds where x265 takes minutes on a laptop
const hevc = (codec) => ffmpeg(
  '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=60', '-f', 'lavfi', '-i', 'sine=330:d=60', '-f', 'lavfi', '-i', 'sine=550:d=60',
  '-i', `${video}/subs.srt`, '-i', `${video}/chapters.txt`, '-map', '0:v', '-map', '1:a', '-map', '2:a', '-map', '3:s', '-map_metadata', '4',
  '-c:v', ...codec, '-c:a', 'aac', '-c:s', 'srt',
  '-metadata:s:a:0', 'language=eng', '-metadata:s:a:1', 'language=urd', '-metadata:s:s:0', 'language=eng', `${video}/01 hevc 1080p.mkv`);
await hevc(['hevc_qsv', '-global_quality', '25']).catch(() => hevc(['libx265', '-preset', 'ultrafast', '-crf', '28']));
await import('./sample-pdf.mjs');
await import('./marked-pdf.mjs');
