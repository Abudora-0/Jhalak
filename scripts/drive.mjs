// Drives a running Jhalak window over the WebView2 debugging port.
// Start the app with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333
export const PORT = process.env.JHALAK_PORT ?? 9333;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function pages() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json`, { signal: AbortSignal.timeout(3000) })).json();
  return list.filter((t) => t.type === 'page');
}

/** Runs a line in every window without waiting for any of them to be ready. */
export async function everywhere(expression) {
  for (const page of await pages()) {
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((done) => {
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression } }));
      ws.onmessage = ws.onclose = ws.onerror = done;
      setTimeout(done, 2000);
    });
    ws.close();
  }
}

/** Connects to a window, waiting up to `timeout` ms for one that matches. */
export async function connect(match = () => true, timeout = 15000) {
  const end = Date.now() + timeout;
  for (;;) {
    const page = await pages().then((l) => l.find(match), () => undefined);
    if (page) return attach(page);
    if (Date.now() > end) throw new Error('no matching window');
    await sleep(100);
  }
}

async function attach(page) {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0;
  const waiting = new Map();
  const errors = [];
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  };
  // A window that closed never answers
  const closed = () => new Error('the window is closed');
  ws.onclose = () => waiting.forEach((done) => done({ error: closed() }));
  const send = (method, params = {}) => new Promise((ok, fail) => {
    if (ws.readyState !== WebSocket.OPEN) return fail(closed());
    waiting.set(++id, (m) => (m.error ? fail(new Error(m.error.message)) : ok(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Runtime.enable');

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expression, timeout = 10000) => {
    const end = Date.now() + timeout;
    for (;;) {
      const v = await evaluate(expression).catch(() => undefined);
      if (v) return v;
      if (Date.now() > end) throw new Error(`timed out: ${expression}`);
      await sleep(50);
    }
  };
  await waitFor(`!!window.__TAURI_INTERNALS__ && document.readyState === 'complete' && !!document.querySelector('header, .screen')`);
  // Chromium drops keys and clicks until the window has been painted once
  await waitFor(`performance.getEntriesByType('paint').length > 0`, 2000).catch(() => {});
  // The guide greets a first run and would take the keys
  await evaluate(`document.querySelector('dialog.guide')?.close()`);
  const mouse = (type, x, y, extra = {}) =>
    send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });
  const click = async (selector) => {
    const [x, y] = await waitFor(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return; const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
    await mouse('mouseMoved', x, y, { button: 'none', buttons: 0 });
    await sleep(60);
    await mouse('mousePressed', x, y);
    await mouse('mouseReleased', x, y);
  };
  const drag = async (from, to, steps = 8) => {
    await mouse('mousePressed', ...from);
    for (let i = 1; i <= steps; i++) {
      await mouse('mouseMoved', from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps);
    }
    await mouse('mouseReleased', ...to);
  };
  const key = async (k, modifiers = 0) => {
    const code = { ' ': 32, Escape: 27, Enter: 13, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46, Tab: 9 }[k] ?? k.toUpperCase().charCodeAt(0);
    const base = { key: k, modifiers, windowsVirtualKeyCode: code };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(k === 'Enter' ? { text: '\r' } : k.length === 1 && !modifiers ? { text: k } : {}) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  };
  return { page, send, evaluate, waitFor, click, drag, key, mouse, errors, close: () => ws.close() };
}
