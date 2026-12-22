// Milestone 0: does mpv behave under an HTML overlay? Run: node scripts/test-spike.mjs [exe]
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { connect, sleep } from './drive.mjs';

const exe = resolve(process.argv[2] ?? 'src-tauri/target/debug/jhalak.exe');
const clip = resolve('fixtures/video/01 hevc 1080p.mkv');
const shots = resolve('fixtures/shots');
mkdirSync(shots, { recursive: true });

let failed = 0;
const check = (name, ok, info = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${info}`);
};

const started = Date.now();
const app = spawn(exe, [clip], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9333' },
});
app.stderr.on('data', (d) => console.log('stderr:', String(d).trim()));
let page;
let exited = false;
app.on('exit', () => (exited = true));

const win = (action, ...args) =>
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/window.ps1', '-ProcessId', app.pid, '-Action', action, ...args], { encoding: 'utf8' }).trim();
const shot = (name) => win('shot', '-Out', `${shots}/spike-${name}.png`);

try {
  const p = (page = await connect());
  const get = (name, format) =>
    p.evaluate(`__TAURI_INTERNALS__.invoke('plugin:libmpv|get_property', { name: '${name}', format: '${format}', windowLabel: __TAURI_INTERNALS__.metadata.currentWindow.label })`);
  const time = () => get('time-pos', 'double');
  const advances = async () => { const a = await time(); await sleep(700); return (await time()) - a > 0.3; };

  await p.waitFor(`parseInt(document.querySelector('#time')?.textContent.split(':').pop()) > 0`);
  check('plays', await advances(), `first second reached ${Date.now() - started} ms after launch`);
  check('hardware decoding', (await get('hwdec-current', 'string')) !== 'no', await get('hwdec-current', 'string'));
  check('hevc 1080p', (await get('video-params/h', 'int64')) === 1080, await get('video-codec', 'string'));
  shot('1280x800');

  for (const [w, h] of [[900, 600], [1300, 720], [700, 480], [1280, 800]]) {
    win('size', '-Width', w, '-Height', h);
    await sleep(250);
    const osd = await get('osd-width', 'int64');
    const inner = await p.evaluate('Math.round(innerWidth * devicePixelRatio)');
    check(`resize ${w}x${h}`, Math.abs(osd - inner) <= 2 && (await advances()), `mpv ${osd}, page ${inner}`);
    if (w === 700) shot('700x480');
  }

  // Many quick resizes, like dragging an edge
  for (let i = 0; i < 40; i++) {
    await p.evaluate(`__TAURI_INTERNALS__.invoke('plugin:window|set_size', { label: __TAURI_INTERNALS__.metadata.currentWindow.label, value: { Logical: { width: ${800 + i * 10}, height: ${500 + i * 6} } } })`);
  }
  check('40 quick resizes', await advances());

  await p.click('.full');
  await sleep(800);
  const full = await p.evaluate('[innerWidth, screen.width, innerHeight, screen.height]');
  check('full screen', full[0] === full[1] && full[2] === full[3] && (await advances()), full.join(' '));
  shot('full');
  await p.click('.full');
  await sleep(500);
  check('leaves full screen', (await p.evaluate('innerWidth < screen.width')) && (await advances()));

  await p.click('.track');
  await sleep(700);
  const at = await time();
  check('click on overlay seeks', at > 28 && at < 34, at?.toFixed(1));
  await p.click('.play');
  await sleep(400);
  check('pause button', !(await advances()));
  await p.click('.play');

  const before = await get('frame-drop-count', 'int64');
  await sleep(10000);
  const dropped = (await get('frame-drop-count', 'int64')) - before;
  check('dropped frames over 10 s', dropped <= 6, `${dropped} of 300`);
  check('no page errors', p.errors.length === 0, p.errors.join(' | '));

  await p.click('.close').catch(() => {});
  for (let i = 0; i < 50 && !exited; i++) await sleep(100);
  check('closes cleanly', exited && app.exitCode === 0, `exit ${app.exitCode}`);
} catch (e) {
  check('run', false, e.message);
} finally {
  page?.close();
  if (!exited) app.kill();
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
