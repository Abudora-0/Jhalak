// Startup time, idle memory and loaded engines for each kind of file. Run: node scripts/measure.mjs [exe]
import { execFileSync, spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { connect, sleep } from './drive.mjs';

const exe = resolve(process.argv[2] ?? 'src-tauri/target/release/jhalak.exe');
const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9333' };
const RUNS = 3;
const files = {
  video: ['fixtures/video/01 hevc 1080p.mkv', `parseInt(document.querySelector('#time')?.textContent.split(':').pop()) >= 0 && document.querySelector('header')?.textContent.includes('1080p HEVC')`],
  image: ['fixtures/images/IMG_2042.jpg', `document.querySelector('img.photo')?.complete && document.querySelector('img.photo').naturalWidth > 0`],
  pdf: ['fixtures/pdf/Lab 05 report.pdf', `document.querySelectorAll('.textLayer span').length > 5`],
};
const powershell = (code) => execFileSync('powershell', ['-NoProfile', '-Command', code], { encoding: 'utf8' }).trim();

for (const [kind, [file, ready]] of Object.entries(files)) {
  const times = [];
  for (let i = 0; i < RUNS; i++) {
    const started = Date.now();
    const app = spawn(exe, [resolve(file)], { env });
    const p = await connect();
    await p.waitFor(ready);
    times.push(Date.now() - started);
    if (i === RUNS - 1) {
      if (kind === 'video') await p.click('[aria-label="Pause"]');
      await sleep(6000);
      const scripts = await p.evaluate(`performance.getEntriesByType('resource').map((r) => r.name.split('/').pop()).filter((n) => /\\.m?js$/.test(n)).join(', ')`);
      // Private memory of the app and every WebView2 process below it
      const memory = powershell(`
        $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId
        $ids = @(${app.pid})
        do { $n = $ids.Count; $ids += $all | Where-Object { $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId } | ForEach-Object ProcessId } while ($ids.Count -gt $n)
        $perf = Get-CimInstance Win32_PerfRawData_PerfProc_Process | Where-Object { $ids -contains $_.IDProcess }
        $own = ($perf | Where-Object IDProcess -eq ${app.pid}).WorkingSetPrivate / 1MB
        $sum = ($perf | Measure-Object WorkingSetPrivate -Sum).Sum / 1MB
        $mpv = [bool](Get-Process -Id ${app.pid}).Modules.Where({ $_.ModuleName -like 'libmpv*' })
        '{0:n0} MB in total, {1:n0} MB in jhalak.exe, {2} processes, mpv loaded: {3}' -f $sum, $own, $ids.Count, $mpv`);
      console.log(`${kind}: ready after ${times.join(', ')} ms\n  ${memory}\n  scripts: ${scripts}`);
    }
    p.close();
    app.kill();
    await sleep(1200);
  }
}
process.exit();
