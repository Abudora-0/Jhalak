// Makes the sample files the tests open. Needs ffmpeg on the PATH.
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ffmpeg = (...args) => run('ffmpeg', ['-v', 'error', '-y', ...args]);
const [video, images, types] = ['fixtures/video', 'fixtures/images', 'fixtures/types'];
mkdirSync(video, { recursive: true });
mkdirSync(images, { recursive: true });
mkdirSync(types, { recursive: true });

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

// One small file of every other type
const clip = (out, ...codec) => ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=352x288:r=25:d=4', '-f', 'lavfi', '-i', 'sine=440:d=4', ...codec, `${types}/${out}`);
const x264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-g', '25', '-pix_fmt', 'yuv420p', '-c:a', 'aac'];
for (const ext of ['m4v', 'ts', 'mts', 'm2ts', '3gp', 'flv']) await clip(`clip.${ext}`, ...x264, ...(ext === 'm4v' ? ['-f', 'mp4'] : []), ...(ext === '3gp' ? ['-ar', '44100'] : []));
await clip('clip.wmv', '-c:v', 'wmv2', '-c:a', 'wmav2');
await clip('clip.mpg', '-c:v', 'mpeg2video', '-c:a', 'mp2');
await clip('clip.mpeg', '-c:v', 'mpeg1video', '-c:a', 'mp2');
await clip('clip.ogv', '-c:v', 'libtheora', '-c:a', 'libvorbis');
writeFileSync(`${types}/code.ts`, 'export const answer = 42;\n'.repeat(20));
const picture = (out, ...args) => ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=640x360', '-frames:v', '1', ...args, `${types}/${out}`);
await picture('photo.tif', '-pix_fmt', 'rgb24', '-compression_algo', 'lzw');
await picture('odd.tif', '-pix_fmt', 'yuv420p');
await picture('photo.avif', '-c:v', 'libaom-av1', '-still-picture', '1', '-cpu-used', '8');
await picture('photo.ico', '-vf', 'scale=128:72');
await picture('photo.jpg');
copyFileSync(`${types}/photo.tif`, `${types}/photo.tiff`);
copyFileSync(`${types}/photo.jpg`, `${types}/photo.jfif`);
// The same container as HEIC, with a picture inside that every Windows 11 can decode
copyFileSync(`${types}/photo.avif`, `${types}/photo.heic`);
writeFileSync(`${types}/bad.heic`, Buffer.concat([Buffer.from('\0\0\0\x18ftypheic\0\0\0\0mif1heic', 'latin1'), Buffer.alloc(400)]));

await import('./sample-pdf.mjs');
await import('./marked-pdf.mjs');
