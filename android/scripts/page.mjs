// Runs JavaScript in the app's page on a device (debug builds only) and prints the result.
//   node scripts/page.mjs "document.title"
// Uses the adb on ADB, or the one on the PATH. ANDROID_SERIAL picks the device.
import { execFileSync } from 'node:child_process';

const adb = (...args) => execFileSync(process.env.ADB ?? 'adb', args, { encoding: 'utf8' });
const pid = adb('shell', 'pidof', 'dev.jhalak.android').trim();
if (!pid) throw new Error('Jhalak is not running');
adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);

const pages = await (await fetch('http://127.0.0.1:9333/json')).json();
const page = pages.findLast((p) => p.type === 'page' && JSON.parse(p.description || '{}').visible !== false) ?? pages[0];
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: process.argv[2], awaitPromise: true, returnByValue: true } }));
const reply = await new Promise((ok) => (socket.onmessage = (m) => { const data = JSON.parse(m.data); if (data.id === 1) ok(data); }));
socket.close();
const { result, exceptionDetails } = reply.result;
if (exceptionDetails) {
  console.error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  process.exitCode = 1;
} else console.log(typeof result.value === 'string' ? result.value : JSON.stringify(result.value, null, 1));
