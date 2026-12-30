// Drives the built app like a user. Run: node scripts/test-app.mjs [view|documents|comic|library|settings|video|gestures|image|edit|pdf|locked|shell|long|daily|repeat|slides|contents|types|undo|excerpt ...]
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { promisify } from 'node:util';
import { PDFDocument, PDFName, PDFString } from '@cantoo/pdf-lib';
import { connect, everywhere, pages, PORT, sleep } from './drive.mjs';

const exe = resolve(process.env.JHALAK_EXE ?? 'src-tauri/target/release/jhalak.exe');
const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` };
const shots = resolve('fixtures/shots');
const work = resolve('fixtures/work');
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
mkdirSync(shots, { recursive: true });

let failed = 0;
const check = (name, ok, info = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info === '' ? '' : `  (${info})`}`);
};
const run = promisify(execFile);
let app;
const win = async (action, ...args) =>
  (await run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/window.ps1', '-ProcessId', app.pid, '-Action', action, ...args])).stdout.trim();
const shot = (name) => win('shot', '-Out', `${shots}/${name}.png`);

const seen = new Set();
function equip(p) {
  p.press = (label) => p.click(`[aria-label="${label}"]`);
  p.text = (selector) => p.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent.replace(/\\s+/g, ' ').trim() ?? null`);
  p.button = async (label) => {
    const at = await p.waitFor(`(() => { const b = [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === ${JSON.stringify(label)} && e.offsetParent); if (!b) return; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await p.mouse('mousePressed', ...at);
    await p.mouse('mouseReleased', ...at);
  };
  p.box = (selector, n = 0) => p.waitFor(`(() => { const e = document.querySelectorAll(${JSON.stringify(selector)})[${n}]; if (!e) return; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  return p;
}
const windows = [];
function launch(args) {
  const child = spawn(exe, args, { env });
  if (app && app.exitCode === null) return;
  app = child;
  app.stderr.on('data', (d) => console.log('stderr:', String(d).trim()));
}
async function fresh(timeout) {
  const p = equip(await connect((t) => !seen.has(t.id) && !t.url.startsWith('about'), timeout));
  seen.add(p.page.id);
  windows.push(p);
  return p;
}
// Every tab has a title bar of its own, and only the one in front counts
const TABS = ':is(.view:not(.off), .home) header [role=tab]';
const tabTitles = `[...document.querySelectorAll('${TABS}')].map((t) => t.title.toLowerCase())`;
/** Moves a tab out, so each test has its file in a window of its own. */
async function moveOut(p, path) {
  await p.evaluate(`[...document.querySelectorAll('${TABS}')].find((t) => t.title.toLowerCase() === ${JSON.stringify(path.toLowerCase())}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))`);
  await p.button('Move to a new window');
  return fresh();
}
async function open(file) {
  const path = resolve(file);
  launch([path]);
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    // It may get a window, join one as a tab, or take over the library's window
    if ((await pages().catch(() => [])).some((t) => !seen.has(t.id) && !t.url.startsWith('about'))) return fresh();
    for (const p of windows) {
      const titles = await p.evaluate(tabTitles).catch(() => null);
      if (titles?.includes(path.toLowerCase())) return moveOut(p, path);
      const only = await p.evaluate(`window.__TAURI_INTERNALS__.invoke('current_tabs').then((t) => t.files.length === 1 && t.files[0].path.toLowerCase())`).catch(() => null);
      if (only === path.toLowerCase()) return p;
    }
    await sleep(100);
  }
  return fresh(1000);
}
async function openEmpty() {
  launch([]);
  return fresh();
}
/** Closes the app, so one test's windows and tabs do not reach the next. */
async function quit() {
  if (app && app.exitCode === null) {
    const gone = once(app, 'exit');
    // Killing the app can leave its engine hung, so the windows are closed instead
    await everywhere(`window.__TAURI_INTERNALS__.invoke('plugin:window|destroy', { label: window.__TAURI_INTERNALS__.metadata.currentWindow.label })`);
    const stuck = setTimeout(() => app.kill(), 8000);
    await gone;
    clearTimeout(stuck);
  }
  // The engine lingers a moment and would answer for the next app
  while (await pages().then(() => true, () => false)) await sleep(200);
  windows.length = 0;
}
const finish = (p, name) => { check(`${name}: no page errors`, p.errors.length === 0, p.errors.join(' | ')); };

const tests = {
  async comic() {
    const books = `${work}/comic`;
    const tar = `${process.env.SystemRoot}\\System32\\tar.exe`;
    const draw = async (folder, size, count) => {
      mkdirSync(folder, { recursive: true });
      await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=1`, '-frames:v', String(count), `${folder}/%02d.png`]);
    };
    const pack = (to, from, format = 'zip') => run(tar, [`--format=${format}`, '-cf', to, '-C', from, '.']);
    for (const folder of ['manga', 'strip', 'other']) mkdirSync(`${books}/${folder}`, { recursive: true });
    await draw(`${work}/pages`, '800x1200', 6);
    await draw(`${work}/long`, '800x3200', 8);
    await draw(`${books}/folder/chapter 1`, '600x900', 3);
    await draw(`${books}/folder/chapter 2`, '600x900', 3);
    await pack(`${books}/manga/manga 1.cbz`, `${work}/pages`);
    copyFileSync(`${books}/manga/manga 1.cbz`, `${books}/manga/manga 2.cbz`);
    await pack(`${books}/strip/webtoon.cbz`, `${work}/long`);
    await pack(`${books}/other/seven.cb7`, `${work}/pages`, '7zip');
    writeFileSync(`${books}/other/broken.cbz`, 'not an archive');

    const drawn = (p, selector) => p.waitFor(`[...document.querySelectorAll(${JSON.stringify(selector)})].some((i) => i.naturalWidth > 0)`);
    const titled = (p, text) => p.waitFor(`document.querySelector('header')?.textContent.replace(/\\s+/g, ' ').trim() === ${JSON.stringify(text)}`, 5000).then(() => true, () => false);
    const is = async (p, name, text) => check(name, await titled(p, text), await p.text('header'));
    const left = (p) => p.evaluate(`[...document.querySelectorAll('.spread img')].map((i) => Math.round(i.getBoundingClientRect().x))`);

    const p = await open(`${books}/manga/manga 1.cbz`);
    await drawn(p, '.spread img');
    await p.key('Home');
    await is(p, 'comic: a book opens page by page', 'manga 1.cbz 1 of 6');
    await p.key('ArrowLeft');
    await is(p, 'comic: right to left turns with the left arrow', 'manga 1.cbz 2 of 6');
    await p.key('ArrowRight');
    await is(p, 'comic: and back with the right arrow', 'manga 1.cbz 1 of 6');
    await p.key('3');
    check('comic: two pages leave the cover alone', (await left(p)).length === 1, String(await left(p)));
    await p.key('ArrowLeft');
    await sleep(300);
    let x = await left(p);
    check('comic: two pages, the first on the right', x.length === 2 && x[0] > x[1], String(x));
    await shot('comic-double');
    await p.key('d');
    await sleep(200);
    x = await left(p);
    check('comic: left to right swaps them', x[0] < x[1], String(x));
    await p.key('+');
    check('comic: zoom', (await p.text('.percent')) === '115%', await p.text('.percent'));
    await p.key('0');
    await p.key('2');
    await p.key('Home');
    const size = await p.evaluate('[innerWidth, innerHeight]');
    await p.mouse('mousePressed', size[0] * 0.9, size[1] * 0.4);
    await p.mouse('mouseReleased', size[0] * 0.9, size[1] * 0.4);
    await is(p, 'comic: a click at the side turns the page', 'manga 1.cbz 2 of 6');
    await p.key('End');
    await p.key('ArrowRight');
    check('comic: the end of a chapter says so', await p.waitFor(`document.querySelector('.end')?.textContent.includes('End of manga 1.cbz')`, 3000).catch(() => false));
    await p.key('ArrowRight');
    await is(p, 'comic: going on opens the next chapter', 'manga 2.cbz 1 of 6');
    await p.key('b');
    check('comic: back to the chapter before', await p.waitFor(`document.querySelector('header').textContent.trim().startsWith('manga 1.cbz')`, 5000).catch(() => false), await p.text('header'));
    await p.key('f');
    await sleep(900);
    check('comic: full screen', (await p.text('header')) === null);
    await p.key('f');
    await sleep(900);
    await p.click('[aria-label="Reading options"]');
    await p.button('white');
    await sleep(200);
    check('comic: background', await p.evaluate(`!!document.querySelector('.reader.white')`));
    await shot('comic-options');
    await p.button('black');
    await p.key('Escape');
    finish(p, 'comic');

    const s = await open(`${books}/strip/webtoon.cbz`);
    await drawn(s, '.slot img');
    await s.key('1');
    await s.key('0');
    await s.key('Home');
    await is(s, 'comic: a long strip opens as one', 'webtoon.cbz 1 of 8');
    const loaded = await s.evaluate(`document.querySelectorAll('.slot img').length`);
    check('comic: only nearby pages are loaded', loaded > 0 && loaded < 5, loaded);
    const at = () => s.evaluate(`document.querySelector('.scroll').scrollTop`);
    await s.key(' ');
    await sleep(700);
    check('comic: space reads on', (await at()) > 300, await at());
    const before = await at();
    await s.key('a');
    await sleep(1500);
    await s.key('a');
    check('comic: scrolls by itself', (await at()) > before + 60, `${before} to ${await at()}`);
    await s.key('w');
    await sleep(400);
    const widths = await s.evaluate(`[document.querySelector('.column').offsetWidth, document.querySelector('.scroll').clientWidth]`);
    check('comic: full width', Math.abs(widths[0] - widths[1]) <= 1, widths.join(' '));
    await s.key('w');
    await s.key('End');
    await is(s, 'comic: jumps to the last page', 'webtoon.cbz 8 of 8');
    await s.key('Home');
    for (let i = 0; i < 3; i++) await s.key('ArrowRight');
    await is(s, 'comic: page by page in a strip', 'webtoon.cbz 4 of 8');
    await sleep(900);
    await shot('comic-strip');
    finish(s, 'comic strip');
    await s.press('Close');
    await sleep(1200);
    const again = await open(`${books}/strip/webtoon.cbz`);
    await is(again, 'comic: opens where you stopped', 'webtoon.cbz 4 of 8');

    const f = await open(`${books}/folder/chapter 1`);
    await drawn(f, '.spread img');
    await f.key('Home');
    await is(f, 'comic: a folder of pictures', 'chapter 1 1 of 3');
    await f.key('n');
    await is(f, 'comic: the next folder is the next chapter', 'chapter 2 1 of 3');
    await f.press('Close');
    await sleep(800);

    const i = await open(`${books}/folder/chapter 1/02.png`);
    await i.waitFor(`document.querySelector('.photo')?.naturalWidth > 0`);
    await i.key('c');
    const front = `[document.querySelector('${TABS}[aria-selected=true]'), document.querySelector('.view:not(.off) header .detail')].map((e) => e?.textContent.trim()).join(' ')`;
    check('comic: from a picture, a tab at that page', await i.waitFor(`${front} === 'chapter 1 2 of 3'`, 8000).catch(() => false), await i.evaluate(front));

    const seven = await open(`${books}/other/seven.cb7`);
    await drawn(seven, '.spread img');
    check('comic: a 7z book is unpacked', (await seven.text('header')).endsWith('of 6'), await seven.text('header'));
    const broken = await open(`${books}/other/broken.cbz`);
    check('comic: a damaged book is explained', await broken.waitFor(`document.body.textContent.includes('could not open this comic')`, 5000).catch(() => false));
  },

  async view() {
    for (const n of [1, 2, 3]) await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=2400x1600', '-frames:v', '1', `${work}/view ${n}.png`]);
    const p = await open(`${work}/view 1.png`);
    await p.waitFor(`document.querySelector('img.photo')?.naturalWidth > 0 && document.querySelector('.strip')`);
    const percent = async () => parseInt(await p.text('.percent'));
    const [w, h] = await p.evaluate('[innerWidth, innerHeight]');
    for (const [source, name] of [['mouse', 'touchpad'], ['touch', 'two fingers']]) {
      await p.key('0');
      const before = await percent();
      await p.send('Input.synthesizePinchGesture', { x: Math.round(w / 3), y: Math.round(h / 2), scaleFactor: 2, gestureSourceType: source });
      await sleep(400);
      check(`view: ${name} pinch zooms the photo`, (await percent()) > before * 1.4, `${before}% to ${await percent()}%`);
    }
    check('view: and never the page', (await p.evaluate('[visualViewport.scale, innerWidth].join()')) === `1,${w}`);
    await p.key('0');
    if (!(await p.evaluate(`!!document.querySelector('aside')`))) await p.key('i');
    await p.press('Hide details');
    check('view: details can be hidden', !(await p.evaluate(`!!document.querySelector('aside')`)));
    await p.key('t');
    check('view: the photo strip can be hidden', !(await p.evaluate(`!!document.querySelector('.strip')`)));
    await p.key('t');
    const stage = () => p.box('.stage');
    const small = await percent();
    const room = await stage();
    await p.press('Photo only');
    await sleep(2600);
    const all = await stage();
    check('view: photo only takes the whole window', all.h >= h - 1 && all.w >= w - 1 && all.h > room.h, `${room.w}x${room.h} to ${all.w}x${all.h}`);
    check('view: the photo grows', (await percent()) > small, `${small}% to ${await percent()}%`);
    check('view: controls fade while the mouse rests', await p.evaluate(`['.head', '.tools'].every((s) => getComputedStyle(document.querySelector(s)).opacity === '0')`));
    await shot('view-only');
    await p.mouse('mouseMoved', w / 2, h / 2, { button: 'none', buttons: 0 });
    await sleep(400);
    check('view: and return when it moves', await p.evaluate(`['.head', '.tools'].every((s) => getComputedStyle(document.querySelector(s)).opacity === '1')`));
    await shot('view-controls');
    await p.key('Escape');
    check('view: Esc brings everything back', await p.evaluate(`!!document.querySelector('.strip') && !document.querySelector('.head.over')`));
    finish(p, 'view');
  },

  async documents() {
    const docs = `${work}/documents`;
    const tar = `${process.env.SystemRoot}\\System32\\tar.exe`;
    const put = (name, text) => {
      mkdirSync(resolve(docs, name, '..'), { recursive: true });
      writeFileSync(`${docs}/${name}`, text);
    };
    const xml = (text) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${text}`;
    const office = async (name, parts) => {
      for (const [path, text] of Object.entries(parts)) put(`parts-${name}/${path}`, xml(text));
      await run(tar, ['--format=zip', '-cf', `${docs}/${name}`, '-C', `${docs}/parts-${name}`, ...Object.keys(parts)]);
      rmSync(`${docs}/parts-${name}`, { recursive: true });
    };
    const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const types = (main, kind) => `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/${main}" ContentType="application/vnd.openxmlformats-officedocument.${kind}+xml"/></Types>`;
    const rels = (list) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target, extra = '']) => `<Relationship Id="${id}" Type="${rel}/${type}" Target="${target}" ${extra}/>`).join('')}</Relationships>`;

    const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="' + rel + '"';
    const para = (text, props = '', run = '') => `<w:p>${props && `<w:pPr>${props}</w:pPr>`}<w:r>${run && `<w:rPr>${run}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
    const link = (id, text) => `<w:p><w:hyperlink r:id="${id}"><w:r><w:t>${text}</w:t></w:r></w:hyperlink></w:p>`;
    const cellOf = (text) => `<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>${para(text)}</w:tc>`;
    const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="8" w:color="000000"/>`).join('');
    await office('report.docx', {
      '[Content_Types].xml': types('word/document.xml', 'wordprocessingml.document.main'),
      '_rels/.rels': rels([['rId1', 'officeDocument', 'word/document.xml']]),
      'word/_rels/document.xml.rels': rels([['rId1', 'styles', 'styles.xml'], ['rId2', 'hyperlink', 'https://example.com/', 'TargetMode="External"'], ['rId3', 'hyperlink', 'javascript:window.pwned=1', 'TargetMode="External"']]),
      'word/styles.xml': `<w:styles ${w}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="40"/><w:color w:val="2457B8"/></w:rPr></w:style></w:styles>`,
      'word/document.xml': `<w:document ${w}><w:body>${para('Quarterly report', '<w:pStyle w:val="Heading1"/>')}${para('A needle in the first page.')}${para('Bold words', '', '<w:b/>')}<w:tbl><w:tblPr><w:tblW w:w="6000" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders></w:tblPr><w:tr>${cellOf('Item')}${cellOf('Cost')}</w:tr><w:tr>${cellOf('Paper')}${cellOf('450')}</w:tr></w:tbl>${link('rId2', 'A web link')}${link('rId3', 'A bad link')}<w:p><w:r><w:br w:type="page"/></w:r></w:p>${para('The needle on page two. سلام')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`,
    });

    const s = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + rel + '"';
    const str = (ref, text, style = 0) => `<c r="${ref}" t="inlineStr" s="${style}"><is><t>${text}</t></is></c>`;
    const num = (ref, value, style = 0) => `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
    const sheetOf = (rows, after = '') => `<worksheet ${s}><sheetData>${rows.map((cells, i) => `<row r="${i + 1}">${cells}</row>`).join('')}</sheetData>${after}</worksheet>`;
    await office('money.xlsx', {
      '[Content_Types].xml': types('xl/workbook.xml', 'spreadsheetml.sheet.main'),
      '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
      'xl/_rels/workbook.xml.rels': rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'worksheet', 'worksheets/sheet2.xml'], ['rId3', 'styles', 'styles.xml']]),
      'xl/workbook.xml': `<workbook ${s}><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/><sheet name="Long" sheetId="2" r:id="rId2"/></sheets></workbook>`,
      'xl/styles.xml': `<styleSheet ${s}><fonts count="2"><font><sz val="11"/></font><font><b/><sz val="11"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFE699"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0"/><xf numFmtId="9"/><xf numFmtId="4"/><xf numFmtId="14"/><xf numFmtId="0" fontId="1" fillId="2"/></cellXfs></styleSheet>`,
      'xl/worksheets/sheet1.xml': sheetOf([str('A1', 'Takings', 4), str('A2', 'Share') + num('B2', 0.256, 1), str('A3', 'Total') + num('B3', 1234.5, 2), str('A4', 'Day') + num('B4', 46382, 3)], '<mergeCells count="1"><mergeCell ref="A1:C1"/></mergeCells>'),
      'xl/worksheets/sheet2.xml': sheetOf(Array.from({ length: 1200 }, (_, i) => num(`A${i + 1}`, i + 1))),
    });

    put('list.csv', 'name;city;amount\nAli;"Lahore; Punjab";1200\nSara;Karachi;80\n');
    put('sample.py', `# A sample\nimport os\n\ndef greet(name):\n    return f"hello {name}"  # needle\n\n${'print(greet("needle"))\n'.repeat(80)}`);
    put('app.ts', 'export const answer: number = 42;\n');
    put('odd.xyz', 'a file of no known type\n');
    put('data.bin', Buffer.from([1, 0, 2, 0]));
    await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x200', '-frames:v', '1', `${docs}/pic.png`]);
    put('notes.md', '# My notes\n\nSome **bold** text with a [file](sample.py).\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nconst x = 1;\n```\n\n![a picture](pic.png)\n\n<script>window.pwned = 1</script><img src="x" onerror="window.pwned = 1">\n\n[bad](javascript:window.pwned=1)\n');

    const has = (p, selector, text = '') => p.waitFor(`[...document.querySelectorAll(${JSON.stringify(selector)})].some((e) => e.textContent.includes(${JSON.stringify(text)}))`, 8000).then(() => true, () => false);
    const light = (p) => p.evaluate(`document.documentElement.classList.contains('light')`);

    const word = await open(`${docs}/report.docx`);
    check('documents: Word pages are drawn', await has(word, 'section.docx', 'Quarterly report'));
    check('documents: with their styles', await word.evaluate(`(() => { const t = [...document.querySelectorAll('section.docx span')].find((e) => e.textContent === 'Quarterly report'); const c = getComputedStyle(t.closest('p')); return getComputedStyle(t).color === 'rgb(36, 87, 184)' || c.color === 'rgb(36, 87, 184)'; })()`));
    check('documents: tables have borders', await word.evaluate(`getComputedStyle(document.querySelector('section.docx td')).borderTopStyle === 'solid'`));
    check('documents: only the Word engine is loaded', (await word.evaluate(`performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /pdf|Video|highlight|markdown/i.test(n)).join()`)) === '');
    await sleep(600);
    await shot('doc-word');
    await word.key('f', 2);
    await word.waitFor(`document.querySelector('.find input')`);
    await word.send('Input.insertText', { text: 'needle' });
    check('documents: find counts the matches', await has(word, '.find span', '1 of 2'), await word.text('.find span'));
    await word.key('Enter');
    check('documents: and steps through them', await has(word, '.find span', '2 of 2'));
    await word.key('Escape');
    await word.evaluate(`[...document.querySelectorAll('section a')].find((a) => a.textContent === 'A bad link').click()`);
    await word.evaluate(`[...document.querySelectorAll('section a')].find((a) => a.textContent === 'A web link').click()`);
    check('documents: a web link asks first', await has(word, 'dialog[open]', 'https://example.com/'));
    await word.key('Escape');
    check('documents: a script link does nothing', await word.evaluate('window.pwned === undefined'));
    const width = async () => (await word.box('section.docx')).w;
    const before = await width();
    const at = await word.box('.area');
    await word.send('Input.synthesizePinchGesture', { x: Math.round(at.w / 2), y: Math.round(at.y + at.h / 2), scaleFactor: 1.6, gestureSourceType: 'mouse' });
    await sleep(400);
    check('documents: pinch zooms a document', (await width()) > before * 1.2, `${before} to ${await width()}`);
    finish(word, 'documents Word');

    const excel = await open(`${docs}/money.xlsx`);
    check('documents: Excel cells', await has(excel, 'td', 'Takings'));
    const cells = await excel.evaluate(`[...document.querySelectorAll('tbody td')].map((e) => e.textContent).filter(Boolean)`);
    check('documents: numbers keep their format', ['26%', '1,234.50', '2026-12-26'].every((v) => cells.includes(v)), cells.join(' | '));
    check('documents: merged, bold and filled', await excel.evaluate(`(() => { const td = document.querySelector('tbody td'); return td.colSpan === 3 && getComputedStyle(td).fontWeight === '700' && getComputedStyle(td).backgroundColor === 'rgb(255, 230, 153)'; })()`));
    check('documents: read on white', await light(excel));
    await shot('doc-excel');
    await excel.button('Long');
    check('documents: the next sheet', await has(excel, 'td', '300'));
    await excel.evaluate(`document.querySelector('.area').scrollTop = 1e6`);
    await sleep(300);
    await excel.evaluate(`document.querySelector('.area').scrollTop = 1e6`);
    await sleep(500);
    check('documents: long sheets fill in while scrolling', (await excel.evaluate(`document.querySelectorAll('tbody tr').length`)) > 600, await excel.evaluate(`document.querySelectorAll('tbody tr').length`));
    finish(excel, 'documents Excel');

    const csv = await open(`${docs}/list.csv`);
    check('documents: CSV with semicolons', await has(csv, 'td', 'Lahore; Punjab'));
    finish(csv, 'documents CSV');

    const code = await open(`${docs}/sample.py`);
    check('documents: code is coloured', await has(code, '.code .hljs-keyword', 'def'));
    check('documents: in the dark, with line numbers', !(await light(code)) && (await code.evaluate(`document.querySelector('.numbers').textContent.split('\\n').length`)) === 86, await code.evaluate(`document.querySelector('.numbers')?.textContent.split('\\n').length`));
    check('documents: the next file is in reach', /of \d+/.test(await code.text('header')), await code.text('header'));
    await code.key('w');
    check('documents: W wraps long lines', await code.evaluate(`!!document.querySelector('.source.wrap') && !document.querySelector('.numbers')`));
    await code.key('w');
    await sleep(400);
    await shot('doc-code');
    put('sample.py', 'print("changed")\n');
    spawn(exe, [resolve(`${docs}/sample.py`)], { env });
    check('documents: a save from an editor shows up', await has(code, '.code', 'changed'));
    finish(code, 'documents code');

    const md = await open(`${docs}/notes.md`);
    check('documents: Markdown is laid out', await has(md, '.paper h1', 'My notes') && (await md.evaluate(`!!document.querySelector('.paper table') && !!document.querySelector('.paper pre .hljs-keyword')`)));
    check('documents: with the pictures beside it', await md.waitFor(`document.querySelector('.paper img').naturalWidth === 320`, 5000).catch(() => false));
    await md.evaluate(`document.querySelectorAll('.paper a').forEach((a) => a.textContent === 'bad' && a.click())`);
    await sleep(300);
    check('documents: no script runs from Markdown', await md.evaluate(`window.pwned === undefined && !document.querySelector('.paper script, .paper [onerror]')`));
    await shot('doc-markdown');
    await md.evaluate(`[...document.querySelectorAll('.paper a')].find((a) => a.textContent === 'file').click()`);
    await sleep(600);
    finish(md, 'documents Markdown');

    const ts = await open(`${docs}/app.ts`);
    check('documents: TypeScript is code, not video', await has(ts, '.code', 'answer'));
    const odd = await open(`${docs}/odd.xyz`);
    check('documents: any text file opens', await has(odd, '.code', 'no known type'));
    finish(odd, 'documents text');
  },

  async tabs() {
    const dir = `${work}/tabs`;
    mkdirSync(dir, { recursive: true });
    const sheet = async (name, line) => {
      const doc = await PDFDocument.create();
      doc.addPage([420, 560]).drawText(line, { x: 40, y: 480, size: 18 });
      writeFileSync(`${dir}/${name}.pdf`, await doc.save());
      return resolve(`${dir}/${name}.pdf`);
    };
    const [one, two] = [await sheet('first', 'Quarterly report draft'), await sheet('second', 'Second file here')];
    writeFileSync(`${dir}/notes.md`, '# Meeting notes\n\nShip on Friday.\n');
    const p = await open(one);
    await p.waitFor(`document.querySelectorAll('.textLayer span').length > 0`);
    const count = (await pages()).length;
    launch([two]);
    const titles = () => p.evaluate(`[...document.querySelectorAll('${TABS}')].map((t) => t.textContent.trim())`);
    const has = (n) => p.waitFor(`document.querySelectorAll('${TABS}').length === ${n}`, 5000).then(() => true, () => false);
    const front = `document.querySelector('${TABS}[aria-selected=true]')?.textContent.trim()`;
    check('tabs: a second PDF joins the window', await has(2), String(await titles()));
    check('tabs: no new window', (await pages()).length === count);
    launch([resolve(`${dir}/notes.md`)]);
    check('tabs: and a document', await has(3), String(await titles()));
    const selected = () => p.evaluate(front);
    check('tabs: the newest one is in front', (await selected()) === 'notes.md', await selected());
    await shot('tabs');
    await p.key('Tab', 2);
    await sleep(200);
    check('tabs: Ctrl+Tab goes round', (await selected()) === 'first.pdf', await selected());
    launch([two]);
    check('tabs: opening a file again shows its tab', await p.waitFor(`${front} === 'second.pdf' && document.querySelectorAll('${TABS}').length === 3`, 5000).catch(() => false), String(await titles()));
    await p.key('w', 2);
    check('tabs: Ctrl+W closes one', await has(2), String(await titles()));
    // The library's cards show what is in a file
    await p.key('l', 2);
    const card = (name) => `[...document.querySelectorAll('.home .card')].find((c) => c.textContent.includes('${name}'))`;
    check('library: a PDF shows its first page', await p.waitFor(`${card('first.pdf')}?.querySelector('img')?.naturalWidth > 0`, 8000).catch(() => false));
    check('library: a document shows its words', await p.waitFor(`${card('notes.md')}?.querySelector('.sheet')?.textContent.includes('Ship on Friday.')`, 8000).catch(() => false));
    await sleep(500);
    await shot('library-previews');
    await p.key('Escape');

    // Rewrite a printed line
    await p.key('Tab', 2);
    await p.waitFor(`${front} === 'first.pdf'`, 3000);
    await p.button('Edit text');
    const line = await p.box('.view:not(.off) .textLayer span');
    await p.mouse('mousePressed', line.x + 10, line.y + line.h / 2);
    await p.mouse('mouseReleased', line.x + 10, line.y + line.h / 2);
    const field = `document.querySelector('.view:not(.off) textarea')`;
    check('edit text: the line becomes a text box', await p.waitFor(`${field}?.value === 'Quarterly report draft'`, 3000).catch(() => false), await p.evaluate(`${field}?.value`));
    const at = await p.box('.view:not(.off) textarea');
    check('edit text: it lies on the line', Math.abs(at.x - line.x) < 12 && Math.abs(at.y - line.y) < line.h / 2, JSON.stringify([at, line]));
    await p.evaluate(`${field}.select()`);
    await p.send('Input.insertText', { text: 'Quarterly report final' });
    await p.key('Escape');
    check('edit text: the old words are covered', await p.waitFor(`!!document.querySelector('.view:not(.off) .over path.cover')`, 3000).catch(() => false));
    await sleep(300);
    await shot('edit-text');
    const other = await moveOut(p, resolve(`${dir}/notes.md`));
    check('tabs: one moves to a window of its own', await other.waitFor(`document.querySelector('.content')?.textContent.includes('Ship on Friday.')`, 8000).catch(() => false));
    finish(other, 'tabs moved');
    finish(p, 'tabs');
  },

  async library() {
    const books = `${work}/library`;
    mkdirSync(`${books}/pages`, { recursive: true });
    await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=800x1200:rate=1', '-frames:v', '4', `${books}/pages/%02d.png`]);
    await run(`${process.env.SystemRoot}\\System32\\tar.exe`, ['--format=zip', '-cf', `${books}/read me.cbz`, '-C', `${books}/pages`, '.']);
    const book = await open(`${books}/read me.cbz`);
    await book.waitFor(`document.querySelector('.spread img')?.naturalWidth > 0`);
    await book.key('Home');
    await book.key('ArrowLeft');
    await sleep(900);
    await book.click('[aria-label="Library"]');
    // The library lies over the file, in the same window
    const e = book;
    await e.waitFor(`!!document.querySelector('.home .card')`, 5000);
    const card = `[...document.querySelectorAll('.card')].find((c) => c.textContent.includes('read me.cbz'))`;
    check('library: lists the book and the page', await e.waitFor(`${card}?.textContent.includes('Page 2 of 4')`, 5000).catch(() => false), await e.evaluate(`${card}?.textContent`));
    check('library: cover picture', await e.waitFor(`${card}?.querySelector('img')?.naturalWidth > 0`, 8000).catch(() => false));
    await sleep(1500);
    await shot('library');
    await e.click('[aria-label="Remove read me.cbz from the library"]');
    check('library: a file can be taken off', await e.waitFor(`!(${card})`, 3000).catch(() => false));
    finish(book, 'library');
    if (await e.evaluate(`document.querySelectorAll('.card').length > 0`)) {
      await e.button('Clear list');
      await e.button('Clear');
    }
    check('library: empty again', await e.waitFor(`document.querySelector('.welcome') !== null`, 3000).catch(() => false));
    finish(e, 'library empty');
  },

  async settings() {
    const e = await openEmpty();
    await e.key(',', 2);
    check('settings: Ctrl+comma opens them', await e.waitFor(`!!document.querySelector('dialog.settings[open]')`, 3000).catch(() => false));
    await e.key('Escape');
    await e.press('Settings');
    const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
    check('settings: version', await e.waitFor(`document.querySelector('.settings h3').textContent === 'Version ${version}'`, 3000).catch(() => false), await e.text('.settings h3'));
    await e.button('Check for updates');
    check('settings: no update when this is the newest', await e.waitFor(`document.querySelector('.settings [role=status]').textContent === 'You have the latest version.'`, 20000).catch(() => false), await e.text('.settings [role=status]'));
    await shot('settings');
    await e.button('Show guide');
    check('settings: shows the guide', await e.waitFor(`!!document.querySelector('dialog.guide[open]') && !document.querySelector('dialog.settings[open]')`, 3000).catch(() => false));
    await e.key('Escape');
    await e.evaluate(`localStorage.removeItem('guide'); location.reload()`);
    check('settings: the guide greets a first run', await e.waitFor(`!!document.querySelector('dialog.guide[open]')`, 8000).catch(() => false));
    await sleep(400);
    await shot('guide');
    await e.button('Got it');
    check('settings: and closes', await e.evaluate(`!document.querySelector('dialog.guide[open]')`));
    finish(e, 'settings');
  },

  async video() {
    copyFileSync('fixtures/video/01 hevc 1080p.mkv', `${work}/01 hevc 1080p.mkv`);
    copyFileSync('fixtures/video/02 short.mp4', `${work}/02 short.mp4`);
    copyFileSync('fixtures/video/10 wide.webm', `${work}/10 wide.webm`);
    const p = await open(`${work}/01 hevc 1080p.mkv`);
    const get = (name, format) => p.evaluate(`__TAURI_INTERNALS__.invoke('plugin:libmpv|get_property', { name: '${name}', format: '${format}', windowLabel: __TAURI_INTERNALS__.metadata.currentWindow.label })`);
    await p.waitFor(`parseInt(document.querySelector('#time')?.textContent.split(':').pop()) > 0`);
    await p.key('0'); // an earlier run may have left a place to resume
    check('video: title and quality', (await p.text('header')) === '01 hevc 1080p.mkv 1080p HEVC', await p.text('header'));
    check('video: chapters', (await p.evaluate(`document.querySelectorAll('.rail i').length`)) === 2);
    const stop = async () => { await p.press('Pause'); await sleep(250); };
    await stop();
    check('video: pauses', await get('pause', 'flag'));
    await p.press('Play');
    await sleep(250);
    check('video: plays again', !(await get('pause', 'flag')));

    await p.click('.speed');
    await p.button('1.5x');
    await sleep(200);
    check('video: speed', (await get('speed', 'double')) === 1.5, await p.text('.speed'));
    await p.key('Backspace');

    await p.press('Subtitles');
    await p.button('English');
    await sleep(300);
    check('video: embedded subtitles', (await get('sid', 'string')) === '1');
    await p.evaluate(`dispatchEvent(new CustomEvent('subtitle', { detail: ${JSON.stringify(resolve('fixtures/video/subs.srt'))} }))`);
    await sleep(400);
    check('video: external subtitles', (await get('current-tracks/sub/external', 'flag')) === true);
    await p.press('Audio track');
    await p.button('Urdu');
    await sleep(300);
    check('video: second audio track', (await get('aid', 'string')) === '2');
    await p.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))`);
    await sleep(200);
    check('video: volume key', (await get('volume', 'double')) === 95, await get('volume', 'double'));
    await p.key('ArrowUp');

    await p.press('Playlist');
    await p.waitFor(`document.querySelectorAll('aside button').length === 3 && [...document.querySelectorAll('aside small')].every((e) => e.textContent)`);
    const list = await p.evaluate(`[...document.querySelectorAll('aside button')].map((b) => b.innerText.replace(/\\n+/g, ' '))`);
    check('video: playlist in Explorer order', list.join('; ') === '01 hevc 1080p.mkv 1:00; 02 short.mp4 0:12; 10 wide.webm 0:06', list.join('; '));
    const pictured = Date.now();
    await p.waitFor(`[...document.querySelectorAll('aside img')].filter((i) => i.naturalWidth > 0).length === 3`, 12000).catch(() => {});
    console.log(`     playlist pictures after ${Date.now() - pictured} ms`);
    check('video: playlist pictures', (await p.evaluate(`[...document.querySelectorAll('aside img')].filter((i) => i.naturalWidth > 0).length`)) === 3);
    await shot('video');
    await p.key('Escape');

    const pictures = (await run('powershell', ['-NoProfile', '-Command', "[Environment]::GetFolderPath('MyPictures')"])).stdout.trim();
    const before = readdirSync(pictures);
    await p.press('Take screenshot');
    await p.waitFor(`document.querySelector('[role=status]')?.textContent.includes('Screenshot')`);
    await sleep(500);
    const made = readdirSync(pictures).filter((f) => !before.includes(f) && f.startsWith('01 hevc 1080p '));
    check('video: screenshot saved', made.length === 1 && statSync(`${pictures}\\${made[0]}`).size > 1000, made.join());
    made.forEach((f) => rmSync(`${pictures}\\${f}`));

    await p.press('Mini player');
    await sleep(900);
    const small = await p.evaluate('[innerWidth, innerHeight]');
    check('video: mini player', small[0] === 400 && Math.abs(small[1] - 225) <= 1, small.join('x'));
    await shot('video-mini');
    await p.press('Leave mini player');
    await sleep(700);
    check('video: back from mini', (await p.evaluate('innerWidth')) > 900, await p.evaluate('innerWidth'));

    const track = await p.box('.track');
    await p.drag([track.x + track.w * 0.2, track.y + 12], [track.x + track.w * 0.5, track.y + 12]);
    await sleep(500);
    const at = await get('time-pos', 'double');
    check('video: drag to seek', at > 28 && at < 33, at?.toFixed(1));

    await stop();
    await p.press('Next');
    await p.waitFor(`document.querySelector('header')?.textContent.trim().startsWith('02 short')`);
    await sleep(600);
    check('video: next file plays', !(await get('pause', 'flag')) && (await get('path', 'string')).endsWith('02 short.mp4'));
    await p.press('Previous');
    await sleep(1200);
    const resumed = await get('time-pos', 'double');
    check('video: resumes where it stopped', resumed > 28 && resumed < 36, resumed?.toFixed(1));
    finish(p, 'video');
    return p;
  },

  async gestures() {
    const file = `${work}/20 gestures.mkv`;
    copyFileSync('fixtures/video/01 hevc 1080p.mkv', file);
    const p = await open(file);
    const get = (name, format) => p.evaluate(`__TAURI_INTERNALS__.invoke('plugin:libmpv|get_property', { name: '${name}', format: '${format}', windowLabel: __TAURI_INTERNALS__.metadata.currentWindow.label })`);
    await p.waitFor(`parseInt(document.querySelector('#time')?.textContent.split(':').pop()) > 0`);
    await p.key('0'); // an earlier run may have left a place to resume
    const resize = (width, height) => p.evaluate(`__TAURI_INTERNALS__.invoke('plugin:window|set_size', { label: __TAURI_INTERNALS__.metadata.currentWindow.label, value: { Logical: { width: ${width}, height: ${height} } } })`);
    await resize(1280, 800);
    await sleep(700);
    const [w, h] = await p.evaluate('[innerWidth, innerHeight]');
    const drag = async (from, to) => { await p.drag(from, to); await sleep(350); };

    await drag([w * 0.75, h * 0.3], [w * 0.75, h * 0.45]);
    const quieter = await get('volume', 'double');
    check('gestures: drag down on the right lowers the volume', quieter < 90, quieter);
    check('gestures: the level is shown', /Volume/.test((await p.text('.hud b')) ?? ''), await p.text('.hud b'));
    await drag([w * 0.25, h * 0.5], [w * 0.25, h * 0.3]);
    const brighter = await get('brightness', 'int64');
    check('gestures: drag up on the left brightens', brighter > 10, brighter);
    check('gestures: dragging does not pause', !(await get('pause', 'flag')));
    await p.key('-');
    await sleep(200);
    check('gestures: minus key darkens', (await get('brightness', 'int64')) === brighter - 5, await get('brightness', 'int64'));

    const before = await get('time-pos', 'double');
    await drag([w * 0.3, h * 0.4], [w * 0.55, h * 0.4]);
    const after = await get('time-pos', 'double');
    check('gestures: drag sideways seeks', after - before > 11 && after - before < 20, `${before.toFixed(1)} to ${after.toFixed(1)}`);

    await p.mouse('mousePressed', w * 0.5, h * 0.4);
    await sleep(800);
    check('gestures: holding doubles the speed', (await get('speed', 'double')) === 2, await get('speed', 'double'));
    await shot('video-hold');
    await p.mouse('mouseReleased', w * 0.5, h * 0.4);
    await sleep(300);
    check('gestures: letting go restores it', (await get('speed', 'double')) === 1 && !(await get('pause', 'flag')));

    const loud = await get('volume', 'double');
    await p.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: w / 2, y: h / 2, deltaX: 0, deltaY: 100 });
    await sleep(250);
    check('gestures: wheel changes the volume', (await get('volume', 'double')) === loud - 5, await get('volume', 'double'));

    await p.key('z');
    await p.key('o');
    await sleep(300);
    check('gestures: fill and rotate', (await get('panscan', 'double')) === 1 && (await get('video-rotate', 'int64')) === 90);
    await p.press('Picture');
    await shot('video-picture');
    await p.button('Reset the picture');
    await sleep(300);
    check('gestures: picture reset', (await get('brightness', 'int64')) === 0 && (await get('panscan', 'double')) === 0 && (await get('video-rotate', 'int64')) === 0);
    await p.key('Escape');
    await p.key('ArrowUp');

    await resize(640, 420);
    await sleep(700);
    const fits = await p.evaluate(`(() => { const r = document.querySelector('.row'); return [r.scrollWidth, r.clientWidth, innerWidth]; })()`);
    check('gestures: controls fit the smallest window', fits[0] <= fits[1], fits.join(' '));
    await shot('video-small');
    // Later parts, and the next video, expect the usual volume
    await p.evaluate(`__TAURI_INTERNALS__.invoke('plugin:libmpv|set_property', { name: 'volume', value: 100, windowLabel: __TAURI_INTERNALS__.metadata.currentWindow.label })`);
    await resize(1280, 800); // the size is remembered when the window closes
    await sleep(500);
    finish(p, 'gestures');

    // Closing while the engine is still starting must not leave it playing by itself
    app.kill();
    await once(app, 'exit');
    for (const wait of [250, 500, 800, 1200]) {
      app = spawn(exe, [resolve(file)], { env });
      const gone = once(app, 'exit').then(([code]) => code);
      await sleep(wait);
      await run('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${app.pid}).CloseMainWindow()`]).catch(() => {});
      const code = await Promise.race([gone, sleep(15000).then(() => 'still open')]);
      check(`gestures: closed ${wait} ms after starting`, code === 0, code);
      if (code === 'still open') { app.kill(); await gone; }
    }
  },

  async image() {
    for (const f of readdirSync('fixtures/images')) copyFileSync(`fixtures/images/${f}`, `${work}/${f}`);
    const p = await open(`${work}/IMG_2042.jpg`);
    await p.waitFor(`document.querySelector('img.photo')?.naturalWidth > 0`);
    check('image: only image engine loaded', (await p.evaluate(`performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /pdf|Video/i.test(n)).join()`)) === '');
    const count = await p.evaluate(`document.querySelectorAll('.strip button').length`);
    check('image: filmstrip', count >= 9, `${count} shown`);
    await p.key('ArrowRight');
    await p.waitFor(`document.querySelector('header')?.textContent.includes('IMG_2043')`);
    await p.waitFor(`document.querySelector('img.photo')?.naturalWidth === 4000`);
    check('image: next with arrow key', true);
    const percent = async () => parseInt(await p.text('.percent'));
    const fit = await percent();
    await p.press('Zoom in');
    check('image: zoom in', (await percent()) > fit, `${fit}% to ${await percent()}%`);
    await p.key('1');
    await sleep(100);
    check('image: actual size', (await percent()) === 100);
    await p.key('0');
    await p.press('Rotate');
    await sleep(200);
    check('image: rotate keeps it inside', (await percent()) < fit, `${await percent()}%`);
    if (!(await p.evaluate(`!!document.querySelector('aside')`))) await p.press('Photo details');
    await sleep(500);
    check('image: details', /4000/.test(await p.text('.middle')), (await p.text('aside')) ?? '');
    await sleep(500);
    await shot('image');

    await p.click('[aria-label="script.svg"]').catch(() => {});
    if (!(await p.text('header')).startsWith('script')) {
      for (let i = 0; i < 12 && !(await p.text('header')).startsWith('script'); i++) { await p.key('ArrowRight'); await sleep(120); }
    }
    check('image: svg script never runs', (await p.evaluate('window.pwned === undefined')) && (await p.evaluate(`document.querySelector('.edit').disabled`)));
    for (let i = 0; i < 12 && !(await p.text('header')).startsWith('broken'); i++) { await p.key('ArrowRight'); await sleep(120); }
    await p.waitFor(`document.querySelector('.broken')`, 4000).then(() => check('image: broken file explained', true), () => check('image: broken file explained', false));

    copyFileSync(`${work}/small.bmp`, `${work}/000 bin me.bmp`);
    const q = await open(`${work}/000 bin me.bmp`);
    await q.waitFor(`document.querySelector('img.photo')?.naturalWidth > 0`);
    await q.press('Delete');
    await sleep(200);
    check('image: delete asks first', existsSync(`${work}/000 bin me.bmp`) && (await q.evaluate(`!!document.querySelector('dialog[open]')`)));
    await q.evaluate(`[...document.querySelectorAll('dialog[open] button')].map((b) => b.textContent).join()`).then((t) => check('image: delete choices', t.length > 0, t));
    await q.evaluate(`[...document.querySelectorAll('dialog[open] button')].at(-1).click()`);
    await sleep(900);
    check('image: deleted, next one shown', !existsSync(`${work}/000 bin me.bmp`) && !(await q.text('header')).startsWith('000'), await q.text('header'));
    finish(p, 'image');
    finish(q, 'image delete');
    return p;
  },

  async edit() {
    copyFileSync('fixtures/images/IMG_2042.jpg', `${work}/edit me.jpg`);
    const size = statSync(`${work}/edit me.jpg`).size;
    const p = await open(`${work}/edit me.jpg`);
    await p.waitFor(`document.querySelector('img.photo')?.naturalWidth > 0`);
    await p.click('.edit');
    await p.waitFor(`document.querySelector('.crop')`);
    await p.button('1:1');
    await sleep(150);
    const crop = await p.box('.crop');
    check('edit: 1:1 crop', Math.abs(crop.w - crop.h) < 1.5, `${crop.w.toFixed()}x${crop.h.toFixed()}`);
    const corner = await p.box('.handle', 3);
    await p.drag([corner.x + corner.w / 2, corner.y + corner.h / 2], [corner.x - 100, corner.y - 100]);
    const after = await p.box('.crop');
    check('edit: crop handle keeps shape', after.w < crop.w - 40 && Math.abs(after.w - after.h) < 1.5, `${after.w.toFixed()}x${after.h.toFixed()}`);
    const slider = await p.box('input[type=range]');
    await p.drag([slider.x + slider.w / 2, slider.y + slider.h / 2], [slider.x + slider.w * 0.7, slider.y + slider.h / 2]);
    await p.evaluate(`document.activeElement.blur()`);
    await shot('edit');
    await p.button('Save a copy');
    check('edit: save dialog', (await win('accept')) === 'accepted');
    await p.waitFor(`/saved/i.test(document.querySelector('[role=status]')?.textContent ?? '')`, 20000);
    const made = readdirSync(work).filter((f) => f.startsWith('edit me') && f !== 'edit me.jpg');
    check('edit: copy written, original untouched', made.length === 1 && statSync(`${work}/edit me.jpg`).size === size, made.join());
    const probe = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', `${work}/${made[0]}`]);
    const [w, h] = probe.stdout.trim().split(',').map(Number);
    check('edit: copy is the cropped square', w === h && w > 300, `${w}x${h}`);
    finish(p, 'edit');
    return p;
  },

  async pdf() {
    copyFileSync('fixtures/pdf/Lab 05 report.pdf', `${work}/Lab 05 report.pdf`);
    const original = readFileSync(`${work}/Lab 05 report.pdf`);
    const p = await open(`${work}/Lab 05 report.pdf`);
    await p.waitFor(`document.querySelectorAll('.textLayer span').length > 5`);
    check('pdf: page count', (await p.text('.count')) === 'Page 1 of 9', await p.text('.count'));
    await sleep(300);
    await shot('pdf-open');

    // Highlight by dragging over a line of text
    await p.button('Highlight');
    const line = await p.box('.textLayer span', 1);
    await p.drag([line.x + 2, line.y + line.h / 2], [line.x + line.w - 4, line.y + line.h / 2]);
    await p.waitFor(`document.querySelectorAll('.under path').length > 0`);
    const strip = await p.box('.under path');
    check('pdf: highlight covers the line', Math.abs(strip.x - line.x) < 12 && strip.w > line.w * 0.9 && Math.abs(strip.y - line.y) < 6, JSON.stringify(strip));

    const pg = await p.box('.page');
    const view = await p.evaluate('innerHeight');
    await p.button('Draw');
    await p.drag([pg.x + 80, view - 230], [pg.x + 260, view - 190], 14);
    check('pdf: draw', (await p.evaluate(`document.querySelectorAll('.over .mark polyline').length`)) >= 1);

    await p.button('Add text');
    const spot = [pg.x + 300, view - 120];
    await p.mouse('mousePressed', ...spot);
    await p.mouse('mouseReleased', ...spot);
    await p.waitFor(`document.activeElement?.tagName === 'TEXTAREA'`);
    await p.send('Input.insertText', { text: 'Checked by lab partner' });
    await p.key('Escape');
    await p.waitFor(`[...document.querySelectorAll('.over text')].some((t) => t.textContent === 'Checked by lab partner')`);
    check('pdf: add text', true);
    await p.key('Escape');

    await p.button('Sign');
    const pad = await p.box('svg.pad');
    await p.drag([pad.x + 60, pad.y + 100], [pad.x + 200, pad.y + 50], 12);
    await p.drag([pad.x + 200, pad.y + 60], [pad.x + 330, pad.y + 110], 12);
    await shot('pdf-sign');
    await p.button('Place on page');
    await sleep(150);
    const at = [pg.x + 420, view - 190];
    await p.mouse('mousePressed', ...at);
    await p.mouse('mouseReleased', ...at);
    await p.waitFor(`document.querySelector('circle.corner')`);
    check('pdf: signature placed and selected', true);
    await shot('pdf');

    await p.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }))`);
    await sleep(100);
    check('pdf: undo', (await p.evaluate(`document.querySelectorAll('.over .mark').length`)) === 2);
    await p.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true }))`);
    await sleep(100);
    check('pdf: redo', (await p.evaluate(`document.querySelectorAll('.over .mark').length`)) === 3);

    await p.press('Search in document');
    await p.waitFor(`document.activeElement?.placeholder === 'Search'`);
    await p.send('Input.insertText', { text: 'section 7' });
    await p.waitFor(`/of 2/.test(document.querySelector('.search output')?.textContent)`);
    await p.key('Enter');
    await p.waitFor(`document.querySelector('.hit.now')`, 4000);
    await sleep(400);
    check('pdf: search', (await p.text('.count')) === 'Page 7 of 9', `${await p.text('.search output')}, ${await p.text('.count')}`);
    await p.key('Escape');

    // Form on page 2
    await p.evaluate(`document.querySelectorAll('nav .item')[0]; document.querySelector('.area').scrollTop = 0`);
    await sleep(200);
    await p.evaluate(`document.querySelector('nav .list').scrollTop = 0`);
    await sleep(500);
    const second = await p.box('[aria-label="Page 2"]');
    await p.mouse('mousePressed', second.x + 40, second.y + 40);
    await p.mouse('mouseReleased', second.x + 40, second.y + 40);
    await p.waitFor(`document.querySelector('.annotationLayer input[type=text], .annotationLayer textarea')`);
    await p.evaluate(`document.querySelector('.annotationLayer input[type=text]').scrollIntoView({ block: 'center' })`);
    await sleep(400);
    await p.click('.annotationLayer input[type=text]');
    await p.send('Input.insertText', { text: 'Ayesha Khan' });
    await p.click('.annotationLayer input[type=checkbox]');
    await sleep(200);
    await shot('pdf-form');

    // Reorder: page 2 goes above page 1
    const a = await p.box('[aria-label="Page 2"]');
    await p.drag([a.x + 40, a.y + 60], [a.x + 40, a.y - 150], 10);
    await sleep(500);
    check('pdf: drag page to a new place', (await p.text('.count')) === 'Page 1 of 9', await p.text('.count'));
    await p.press('Rotate page');
    await sleep(500);
    const turned = await p.box('.page');
    check('pdf: rotate page', turned.w > turned.h, `${turned.w.toFixed()}x${turned.h.toFixed()}`);
    check('pdf: marked as edited', (await p.text('header')).endsWith('edited'), await p.text('header'));

    await p.button('Save');
    await p.button('Save a copy');
    check('pdf: save dialog', (await win('accept')) === 'accepted');
    await p.waitFor(`/^(Saved|Could)/.test(document.querySelector('[role=status]')?.textContent ?? '')`, 20000);
    const copy = `${work}/Lab 05 report copy.pdf`;
    check('pdf: copy saved, original untouched', existsSync(copy) && readFileSync(`${work}/Lab 05 report.pdf`).equals(original), await p.text('[role=status]'));
    if (existsSync(copy)) {
      const doc = await PDFDocument.load(readFileSync(copy));
      const kinds = (n) => (doc.getPage(n).node.Annots()?.asArray() ?? []).map((r) => doc.context.lookup(r).get(PDFName.of('Subtype'))?.asString());
      check('pdf: saved marks', ['/Highlight', '/Ink', '/FreeText'].every((k) => kinds(1).includes(k)), kinds(1).join(' '));
      check('pdf: saved order and rotation', doc.getPageCount() === 9 && doc.getPage(0).getRotation().angle === 90);
      check('pdf: saved form', doc.getForm().getTextField('name').getText() === 'Ayesha Khan' && doc.getForm().getCheckBox('submitted').isChecked());
    }
    check('pdf: nothing left behind', !readdirSync(work).some((f) => /tmp|temp|part/i.test(f)), readdirSync(work).filter((f) => /pdf|tmp/i.test(f)).join());

    // Unsaved changes stop the window from closing
    await p.press('Rotate page');
    await p.press('Close');
    await p.waitFor(`document.querySelector('dialog[open]')?.textContent.includes('Save your changes?')`);
    check('pdf: warns on close', true);
    await shot('pdf-close');
    await p.key('Escape');
    await sleep(300);
    check('pdf: stays open after Escape', (await pages()).some((t) => t.id === p.page.id));
    finish(p, 'pdf');
    return p;
  },

  async shell() {
    readdirSync(work).filter((f) => f.endsWith('.pdf')).forEach((f) => rmSync(`${work}/${f}`)); // left by the PDF part
    copyFileSync('fixtures/images/pic.webp', `${work}/pic.webp`);
    copyFileSync('fixtures/pdf/appendix.pdf', `${work}/appendix.pdf`);
    const invoke = (p, command, args) => p.evaluate(`__TAURI_INTERNALS__.invoke('${command}', ${args})`);
    const label = '__TAURI_INTERNALS__.metadata.currentWindow.label';
    const p = await open(`${work}/pic.webp`);
    await p.waitFor(`document.querySelector('img.photo')?.naturalWidth > 0`);
    await invoke(p, 'plugin:window|set_size', `{ label: ${label}, value: { Logical: { width: 1010, height: 690 } } }`);
    await sleep(400);

    const gone = once(app, 'exit');
    await p.press('Close'); // the only window, so the app ends
    await gone;
    windows.length = 0;
    const again = await open(`${work}/pic.webp`);
    await again.waitFor(`document.querySelector('img.photo')?.naturalWidth > 0`);
    check('shell: window size remembered', (await again.evaluate('Math.abs(innerWidth - 1010) <= 1 && Math.abs(innerHeight - 690) <= 1')), await again.evaluate('innerWidth + "x" + innerHeight'));
    await invoke(again, 'plugin:window|set_size', `{ label: ${label}, value: { Logical: { width: 1280, height: 800 } } }`);

    const e = await openEmpty();
    check('shell: empty window', /open/i.test(await e.evaluate('document.body.innerText')), (await e.evaluate('document.body.innerText')).replace(/\n+/g, ' '));
    await shot('empty');
    const drop = (q, ...files) => invoke(q, 'plugin:event|emit_to', `{ target: { kind: 'Webview', label: ${label} }, event: 'tauri://drag-drop', payload: { paths: ${JSON.stringify(files.map((f) => resolve(f)))}, position: { x: 100, y: 100 } } }`);
    writeFileSync(`${work}/unknown.bin`, Buffer.from([1, 0, 2]));
    await drop(e, `${work}/unknown.bin`);
    await e.waitFor(`document.querySelector('[role=status]')?.textContent.trim()`);
    check('shell: unsupported file explained', true, await e.text('[role=status]'));
    const before = (await pages()).length;
    await drop(e, `${work}/appendix.pdf`);
    const d = e;
    await d.waitFor(`document.querySelectorAll('.textLayer span').length > 5`);
    await sleep(300);
    check('shell: a dropped PDF fills the empty window', (await pages()).length === before);
    copyFileSync('fixtures/pdf/marked.pdf', `${work}/marked.pdf`);
    await d.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', ctrlKey: true }))`);
    await d.waitFor(`document.querySelector('header')?.textContent.includes('marked.pdf')`);
    await d.waitFor(`document.querySelectorAll('.textLayer span').length > 0`);
    check('shell: next PDF in the folder', true);
    check('shell: PDF colours are light', (await d.evaluate(`getComputedStyle(document.documentElement).colorScheme`)).includes('light'));
    finish(again, 'shell');
  },

  async long() {
    const started = Date.now();
    const p = await open('fixtures/pdf/long.pdf');
    await p.waitFor(`document.querySelectorAll('.textLayer span').length > 5`);
    console.log(`     300 pages, first page after ${Date.now() - started} ms`);
    await p.key('End').catch(() => {});
    await p.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }))`);
    await p.waitFor(`document.querySelector('.count')?.textContent === 'Page 300 of 300'`);
    await p.waitFor(`[...document.querySelectorAll('.textLayer span')].some((s) => s.textContent === 'Section 300')`);
    check('long: jumps to the last page', true);
    const alive = await p.evaluate(`document.querySelectorAll('.page').length`);
    check('long: only nearby pages are drawn', alive <= 6, `${alive} pages`);
    // Scroll through quickly and count slow frames
    const slow = await p.evaluate(`(async () => { const a = document.querySelector('.area'); let last = performance.now(), slow = 0; for (let i = 0; i < 120; i++) { a.scrollTop -= 300; await new Promise(requestAnimationFrame); const now = performance.now(); if (now - last > 50) slow++; last = now; } return slow; })()`);
    check('long: scrolling stays smooth', slow < 24, `${slow} of 120 frames over 50 ms`);
    const search = Date.now();
    await p.press('Search in document');
    await p.waitFor(`document.activeElement?.placeholder === 'Search'`);
    await p.send('Input.insertText', { text: 'Section 299' });
    await p.waitFor(`/of 1$/.test(document.querySelector('.search output')?.textContent)`, 20000);
    console.log(`     searched 300 pages in ${Date.now() - search} ms`);
    finish(p, 'long');
  },

  /** Small things people do without thinking. */
  async daily() {
    const odd = `${work}/100% [odd] #1 & caf\u00e9`;
    mkdirSync(odd);
    copyFileSync('fixtures/video/02 short.mp4', `${odd}/clip #1 50%.mp4`);
    copyFileSync('fixtures/images/IMG_2042.jpg', `${odd}/photo #2 [x].jpg`);
    copyFileSync('fixtures/images/small.bmp', `${odd}/\u062a\u0635\u0648\u06cc\u0631.bmp`);
    copyFileSync('fixtures/pdf/Lab 05 report.pdf', `${odd}/report #3 50%.pdf`);
    const has = (p, label) => p.evaluate(`!!document.querySelector('[aria-label="${label}"]')`);
    const status = (p) => p.text('.wrap[role=status] span');

    const v = await open(`${odd}/clip #1 50%.mp4`);
    await v.waitFor(`parseInt(document.querySelector('#time')?.textContent.split(':').pop()) > 0`);
    await v.press('Mute');
    await v.waitFor(`document.querySelector('[aria-label="Unmute"]')`);
    await v.key(' ');
    await sleep(300);
    check('daily: Space pauses after a click on Mute', (await has(v, 'Play')) && (await has(v, 'Unmute')));
    await v.key('c');
    await sleep(200);
    check('daily: subtitle key answers', /subtitles/i.test(await v.evaluate('document.body.textContent')));
    await v.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }))`);
    await v.press('Play');
    await sleep(2200);
    check('daily: video stops at its end', (await has(v, 'Play')) && (await v.text('#time')) !== '0:00', await v.text('#time'));
    await v.press('Play');
    await sleep(1200);
    check('daily: Play starts it again', (await has(v, 'Pause')) && parseInt((await v.text('#time')).split(':').pop()) < 5, await v.text('#time'));
    finish(v, 'daily video');

    const i = await open(`${odd}/photo #2 [x].jpg`);
    await i.waitFor(`document.querySelector('img.photo')?.naturalWidth > 0 && document.querySelectorAll('.strip button').length === 2`);
    await i.key('r');
    await i.key('e');
    await i.waitFor(`document.querySelector('.crop')`);
    await i.button('Cancel');
    await i.waitFor(`document.querySelector('.strip')`, 1500).then(() => check('daily: leaving the editor unchanged asks nothing', true), () => check('daily: leaving the editor unchanged asks nothing', false));
    const wide = await i.evaluate('innerWidth');
    await i.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'F11' }))`);
    await sleep(900);
    check('daily: photo in full screen', (await i.evaluate('innerWidth')) > wide && !(await i.evaluate(`!!document.querySelector('header, .strip, .tools')`)));
    await shot('image-full');
    await i.key('Escape');
    await i.waitFor(`document.querySelector('.strip')`);
    await i.key('ArrowRight');
    await i.waitFor(`document.querySelector('img.photo')?.naturalWidth === 640`);
    check('daily: names with signs and Urdu work', true);
    const photos = (await pages()).length;
    const here = await i.text('header');
    spawn(exe, [resolve(`${odd}/\u062a\u0635\u0648\u06cc\u0631.bmp`)], { env });
    await sleep(1500);
    check('daily: a photo reached with the arrows is not opened twice', (await pages()).length === photos, here);
    finish(i, 'daily image');

    const p = await open(`${odd}/report #3 50%.pdf`);
    await p.waitFor(`document.querySelectorAll('.textLayer span').length > 5`);
    const top = () => p.evaluate(`Math.round(document.querySelector('.area').scrollTop)`);
    await p.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))`);
    const line = await top();
    await p.key(' ');
    check('daily: arrow and Space scroll a PDF', line === 60 && (await top()) > 300, `${line}, ${await top()}`);

    // A newer version on disk shows up when the file is opened again
    const count = (await pages()).length;
    copyFileSync('fixtures/pdf/appendix.pdf', `${odd}/report #3 50%.pdf`);
    spawn(exe, [resolve(`${odd}/report #3 50%.pdf`)], { env });
    await p.waitFor(`document.querySelector('.count')?.textContent !== 'Page 1 of 9' && document.querySelectorAll('.textLayer span').length > 0 && !/of [09]$/.test(document.querySelector('.count').textContent)`, 6000).catch(() => {});
    check('daily: opening again shows the newer file in the same window', (await pages()).length === count && !/of 9/.test(await p.text('.count')), await p.text('.count'));

    await p.button('Add text');
    const sheet = await p.box('.page');
    const type = async (x, y, text) => {
      await p.mouse('mousePressed', x, y);
      await p.mouse('mouseReleased', x, y);
      await p.waitFor(`document.activeElement?.tagName === 'TEXTAREA'`);
      await p.send('Input.insertText', { text });
    };
    await type(sheet.x + 120, 400, 'typed, then scrolled away');
    await p.evaluate(`document.querySelector('.area').scrollTop = 1e6`);
    await sleep(500);
    await p.evaluate(`document.querySelector('.area').scrollTop = 0`);
    await sleep(700);
    check('daily: text survives scrolling away', await p.evaluate(`[...document.querySelectorAll('.over text')].map((t) => t.textContent).concat([...document.querySelectorAll('textarea')].map((t) => t.value)).includes('typed, then scrolled away')`));
    await p.evaluate(`document.activeElement?.blur()`);
    await sleep(150);
    await type(sheet.x + 120, 480, 'typed, then closed');
    await p.evaluate(`void __TAURI_INTERNALS__.invoke('plugin:window|close', { label: __TAURI_INTERNALS__.metadata.currentWindow.label })`);
    await p.waitFor(`document.querySelector('dialog[open]')`, 2500).then(() => check('daily: closing while typing asks to save', true), () => check('daily: closing while typing asks to save', false));
    await p.key('Escape');
    finish(p, 'daily pdf');

    writeFileSync(`${work}/unknown.bin`, Buffer.from([1, 0, 2]));
    spawn(exe, [resolve(`${work}/unknown.bin`)], { env });
    const e = await connect((t) => !seen.has(t.id) && !t.url.startsWith('about'));
    seen.add(e.page.id);
    e.text = (selector) => e.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent.trim() ?? null`);
    await e.waitFor(`document.querySelector('.wrap[role=status] span')`, 3000).catch(() => {});
    check('daily: starting with an unsupported file says so', /unknown\.bin/.test((await status(e)) ?? ''), await status(e));
    finish(e, 'daily empty');
    const places = (await win('info')).split(/\r?\n/).map((l) => l.match(/(-?\d+,-?\d+) \d+x/)?.[1]).filter(Boolean);
    check('daily: no window hides another', new Set(places).size === places.length, places.join(' ; '));
  },

  /** Repeat, and the size and timing of subtitles and sound. */
  async repeat() {
    copyFileSync('fixtures/video/01 hevc 1080p.mkv', `${work}/r1.mkv`);
    copyFileSync('fixtures/video/02 short.mp4', `${work}/r2.mp4`);
    const p = await open(`${work}/r1.mkv`);
    const get = (name, format) => p.evaluate(`__TAURI_INTERNALS__.invoke('plugin:libmpv|get_property', { name: '${name}', format: '${format}', windowLabel: __TAURI_INTERNALS__.metadata.currentWindow.label })`);
    const near = (a, b) => Math.abs(a - b) < 0.06;
    const said = () => p.text('.wrap[role=status] span');
    await p.waitFor(`parseInt(document.querySelector('#time')?.textContent.split(':').pop()) > 0`);

    await p.press('Subtitles');
    await p.button('English');
    await sleep(200);
    await p.press('Subtitles');
    await p.press('Larger subtitles');
    await p.press('Larger subtitles');
    await p.press('Subtitles later');
    await sleep(200);
    check('repeat: subtitle size', near(await get('sub-scale', 'double'), 1.2), await get('sub-scale', 'double'));
    check('repeat: subtitle timing', near(await get('sub-delay', 'double'), 0.1), await get('sub-delay', 'double'));
    await shot('video-subtitles');
    await p.key('Escape');
    await p.key('g');
    await p.key('g');
    await sleep(200);
    check('repeat: timing key', near(await get('sub-delay', 'double'), -0.1) && (await said()) === 'Subtitles: 0.1 s earlier', await said());
    await p.press('Audio track');
    await p.press('Audio later');
    await sleep(200);
    check('repeat: audio timing', near(await get('audio-delay', 'double'), 0.1));
    await p.key('Escape');

    await p.press('Pause');
    await p.key('1');
    await sleep(300);
    await p.key('r');
    await p.key('ArrowRight');
    await sleep(300);
    await p.key('r');
    await sleep(300);
    const [from, to] = [await get('ab-loop-a', 'double'), await get('ab-loop-b', 'double')];
    check('repeat: part from 6 to 11 s', near(from, 6) && near(to, 11), `${from} to ${to}`);
    check('repeat: goes back to the start of the part', near(await get('time-pos', 'double'), 6), await get('time-pos', 'double'));
    await shot('video-repeat');
    await p.press('Play');
    let furthest = 0;
    let turned = false;
    for (let i = 0, last = 0; i < 32; i++) {
      const t = await get('time-pos', 'double');
      furthest = Math.max(furthest, t);
      if (t < last - 2) turned = true;
      last = t;
      await sleep(200);
    }
    check('repeat: the part plays again', turned && furthest < 11.3, `furthest ${furthest.toFixed(2)}`);
    await p.key('r');
    await sleep(200);
    check('repeat: off', (await get('ab-loop-a', 'string')) === 'no' && !(await p.evaluate(`!!document.querySelector('.part')`)));

    await p.key('n');
    await p.waitFor(`document.querySelector('header')?.textContent.includes('r2.mp4')`);
    await p.waitFor(`parseInt(document.querySelector('#time')?.textContent.split(':').pop()) > 0`);
    check('repeat: the next video starts in step, size stays', (await get('sub-delay', 'double')) === 0 && (await get('audio-delay', 'double')) === 0 && near(await get('sub-scale', 'double'), 1.2));
    await p.press('Repeat');
    await p.button('Repeat this video');
    await p.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }))`);
    await sleep(2600);
    const now = await get('time-pos', 'double');
    check('repeat: the whole video plays again', now < 5 && !(await get('pause', 'flag')) && (await p.text('header')).includes('r2.mp4'), now);

    await p.key('F1');
    await p.waitFor(`document.querySelector('dialog[open] kbd')`);
    check('repeat: shortcut list is for video', /Mini player/.test(await p.text('dialog[open]')) && !/Slideshow/.test(await p.text('dialog[open]')));
    await sleep(200);
    await shot('shortcuts-video');
    await p.key('Escape');
    await p.evaluate(`localStorage.removeItem('subScale')`);
    finish(p, 'repeat');
  },

  /** Copy, print and slideshow. */
  async slides() {
    const folder = `${work}/slides`;
    mkdirSync(folder);
    for (const f of ['IMG_2041.jpg', 'IMG_2042.jpg', 'script.svg']) copyFileSync(`fixtures/images/${f}`, `${folder}/${f}`);
    const p = await open(`${folder}/IMG_2041.jpg`);
    await p.waitFor(`document.querySelector('img.photo')?.naturalWidth > 0 && document.querySelectorAll('.strip button').length === 3`);
    const size = await p.evaluate(`(() => { const i = document.querySelector('img.photo'); return [i.naturalWidth, i.naturalHeight]; })()`);
    // The real clipboard belongs to whoever is using this computer
    await p.evaluate(`navigator.clipboard.write = async ([item]) => { const b = await createImageBitmap(await item.getType('image/png')); window.copied = [b.width, b.height]; }`);
    await p.key('r');
    await p.press('Copy');
    await p.waitFor('window.copied');
    check('slides: copies the picture as it is turned', (await p.evaluate('copied.join()')) === [...size].reverse().join(), await p.evaluate('copied.join()'));
    await shot('image-tools');

    await stubPrint(p);
    await p.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true }))`);
    await p.waitFor('window.printed');
    const sheet = await paper(p, 'image');
    check('slides: prints on one sheet', sheet.length === 1, sheet.join(' '));

    await p.press('Slideshow');
    await sleep(900);
    const name = () => p.evaluate(`document.querySelector('img.photo').alt`);
    check('slides: slideshow fills the screen', !(await p.evaluate(`!!document.querySelector('header, .strip, .tools')`)) && (await name()) === 'IMG_2041.jpg');
    await p.waitFor(`document.querySelector('img.photo')?.alt === 'IMG_2042.jpg'`, 6000);
    check('slides: goes on by itself', true);
    await p.key(' ');
    await sleep(4600);
    check('slides: Space pauses', (await name()) === 'IMG_2042.jpg');
    await p.key('Escape');
    await p.waitFor(`document.querySelector('.strip')`);
    await sleep(4600);
    check('slides: Escape ends it', (await name()) === 'IMG_2042.jpg');

    await p.key('ArrowRight');
    await p.waitFor(`document.querySelector('img.photo')?.alt === 'script.svg' && document.querySelector('img.photo').naturalWidth > 0`);
    await p.evaluate('window.copied = null');
    await p.press('Copy');
    await p.waitFor('window.copied');
    check('slides: an SVG is copied large', Math.max(...(await p.evaluate('copied'))) === 2400, await p.evaluate('copied.join()'));
    finish(p, 'slides');
  },

  /** Contents, page numbers, dark pages, removing a page, printing and coming back. */
  async contents() {
    const file = `${work}/contents.pdf`;
    const made = await PDFDocument.load(readFileSync('fixtures/pdf/Lab 05 report.pdf'));
    addOutline(made, [['Lab report', 0], ['Method', 2, [['Setup', 2], ['Results, far down the page', 3, [], 200]]], ['Summary', 7]]);
    writeFileSync(file, await made.save());

    let p = await open(file);
    await p.waitFor(`document.querySelectorAll('.textLayer span').length > 5`);
    const count = () => p.text('.count');
    await p.button('Contents');
    await p.waitFor(`document.querySelectorAll('.entry small').length === 5`);
    check('contents: list', (await p.evaluate(`[...document.querySelectorAll('.go')].map((e) => e.innerText.replace(/\\n/g, ' ')).join('; ')`)) === 'Lab report 1; Method 3; Setup 3; Results, far down the page 4; Summary 8', await p.evaluate(`[...document.querySelectorAll('.go')].map((e) => e.innerText.replace(/\\n/g, ' ')).join('; ')`));
    await p.click('.entry:nth-child(5) .go');
    await p.waitFor(`document.querySelector('.count').textContent === 'Page 8 of 9'`);
    check('contents: goes to the page and marks the entry', (await p.text('.go[aria-current=true] span')) === 'Summary');
    await p.click('.entry:nth-child(4) .go');
    await p.waitFor(`document.querySelector('.go[aria-current=true] span')?.textContent.startsWith('Results')`);
    check('contents: goes to the place on the page', await p.evaluate(`document.querySelector('.area').scrollTop > document.querySelector('.slot').offsetTop && [...document.querySelectorAll('.slot')].some((s) => { const d = document.querySelector('.area').scrollTop - s.offsetTop; return d > 200 && d < s.offsetHeight; })`));
    await sleep(500);
    await shot('pdf-contents');
    await p.press('Close Method');
    check('contents: folds', (await p.evaluate(`document.querySelectorAll('.entry').length`)) === 3 && (await p.text('.go[aria-current=true] span')) === 'Method');

    await p.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'g', ctrlKey: true }))`);
    await p.waitFor(`document.activeElement?.getAttribute('aria-label') === 'Page number'`);
    await p.send('Input.insertText', { text: '6' });
    await p.key('Enter');
    await p.waitFor(`document.querySelector('.count')?.textContent === 'Page 6 of 9'`);
    check('contents: go to page 6', true);
    await p.press('Dark pages');
    await sleep(500);
    check('contents: dark pages', (await p.evaluate(`getComputedStyle(document.querySelector('.slot')).filter`)).startsWith('invert'));
    await shot('pdf-dark');
    await p.key('d');

    await p.button('Pages');
    await p.button('Pages'); // the first is the tab, now the button for the menu
    await p.waitFor(`document.querySelector('[role=menu]') || (document.querySelector('.more').click(), false)`);
    await p.button('Remove page 6');
    await p.waitFor(`document.querySelector('.count').textContent === 'Page 6 of 8'`);
    await p.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }))`);
    await p.waitFor(`document.querySelector('.count').textContent.endsWith('of 9')`);
    check('contents: removes a page, and undo brings it back', true);
    await p.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true }))`);
    await p.waitFor(`document.querySelector('.count').textContent.endsWith('of 8')`);

    await stubPrint(p);
    await p.press('Print');
    await p.waitFor('window.printed', 30000);
    const sheets = await paper(p, 'pdf');
    check('contents: every page gets one sheet', sheets.length === 8, sheets.join(' '));

    await p.button('Save');
    await p.button('Overwrite');
    await p.waitFor(`document.querySelector('[role=status]')?.textContent.includes('Saved')`);
    const saved = await PDFDocument.load(readFileSync(file));
    check('contents: saved without the page', saved.getPageCount() === 8, saved.getPageCount());
    await p.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'g', ctrlKey: true }))`);
    await p.waitFor(`document.activeElement?.getAttribute('aria-label') === 'Page number'`);
    await p.send('Input.insertText', { text: '7' });
    await p.key('Enter');
    await sleep(800);
    finish(p, 'contents');
    await p.press('Close');
    await sleep(1000);

    p = await open(file);
    await p.waitFor(`document.querySelector('.count')?.textContent === 'Page 7 of 8'`);
    check('contents: opens where it was left', true, await p.text('.wrap[role=status] span'));
    finish(p, 'contents again');
  },

  /** Every file type plays or shows, and the ones that can be edited can be saved. */
  async types() {
    const folder = `${work}/types`;
    mkdirSync(folder);
    for (const f of readdirSync('fixtures/types')) copyFileSync(`fixtures/types/${f}`, `${folder}/${f}`);
    const v = await open(`${folder}/clip.3gp`);
    const get = (name, format) => v.evaluate(`__TAURI_INTERNALS__.invoke('plugin:libmpv|get_property', { name: '${name}', format: '${format}', windowLabel: __TAURI_INTERNALS__.metadata.currentWindow.label })`);
    const videos = readdirSync(folder).filter((f) => f.startsWith('clip.'));
    await v.waitFor(`parseInt(document.querySelector('#time')?.textContent.split(':').pop()) > 0`);
    await v.press('Repeat');
    await v.button('Go on to the next video');
    await sleep(200);
    check('types: next video by itself can be turned off', (await v.evaluate(`localStorage.getItem('onward')`)) === 'off');
    await v.press('Playlist');
    await v.waitFor(`document.querySelectorAll('aside button').length > 0`);
    check('types: code is not in the playlist', !(await v.text('aside')).includes('code.ts'));
    await v.key('Escape');
    for (const [n, name] of videos.entries()) {
      if (n) await v.key('n');
      const plays = await v.waitFor(`document.querySelector('header')?.textContent.trim().startsWith('${name} ') && parseInt(document.querySelector('#time').textContent.split(':').pop()) > 0`, 6000).catch(() => false);
      const facts = async () => [await get('video-params/w', 'int64'), await get('current-tracks/audio/codec', 'string')];
      let at = null;
      for (let i = 0; plays && !at && i < 30; i++) at = await facts().catch(() => sleep(100)); // the first frame takes a moment
      check(`types: ${name} plays`, at?.[0] === 352 && !!at[1], String(at));
    }
    await v.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }))`);
    await v.waitFor(`document.querySelector('header')?.textContent.trim().startsWith('clip.ts') && parseInt(document.querySelector('#time').textContent.split(':').pop()) > 0`);
    await v.key('9');
    await sleep(1500);
    check('types: stays on this video when told to', (await v.text('header')).startsWith('clip.ts') && (await get('eof-reached', 'flag')), await v.text('header'));
    for (let i = 0; i < 8; i++) await v.key('ArrowUp');
    await sleep(200);
    check('types: louder than the file', (await get('volume', 'double')) === 130 && (await v.text('.hud b')) === 'Volume 130%', await get('volume', 'double'));
    await shot('video-loud');
    await v.evaluate(`localStorage.removeItem('onward')`);
    rmSync(`${folder}/clip.wmv`);
    await v.key('n');
    check('types: a video deleted elsewhere is explained', await v.waitFor(`document.body.textContent.includes('no longer there')`, 4000).catch(() => false), await v.text('header'));
    await v.key('b');
    await v.waitFor(`document.querySelector('header')?.textContent.trim().startsWith('clip.ts')`);
    check('types: extra volume is not kept', (await v.evaluate(`localStorage.getItem('volume')`)) === '100');
    finish(v, 'types video');

    const p = await open(`${folder}/photo.avif`);
    await p.waitFor(`/ of 9$/.test(document.querySelector('header').textContent.trim())`); // the arrow keys need the list
    for (const [name, size] of [['photo.avif', 640], ['photo.heic', 640], ['photo.ico', 128], ['photo.jfif', 640], ['photo.jpg', 640], ['photo.tif', 640], ['photo.tiff', 640]]) {
      const ok = await p.waitFor(`document.querySelector('img.photo')?.alt === '${name}' && document.querySelector('img.photo').naturalWidth`, 5000).catch(() => 0);
      check(`types: ${name} shows`, ok === size, ok || (await p.text('header')));
      if (name !== 'photo.tiff') await p.key('ArrowRight');
    }
    await p.waitFor(`[...document.querySelectorAll('.strip img')].filter((i) => i.naturalWidth > 0).length >= 7`, 6000).catch(() => {});
    check('types: filmstrip pictures', (await p.evaluate(`[...document.querySelectorAll('.strip img')].filter((i) => i.naturalWidth > 0).length`)) === 7);
    await shot('image-types');
    const edit = (dest) => `{ path: ${JSON.stringify(folder.replaceAll('/', '\\') + '\\')} + name, dest: ${JSON.stringify(folder)} + '/${dest}', edit: { turns: 0, flipped: false, crop: { x: 0, y: 0, w: 640, h: 360 }, size: { w: 320, h: 180 }, matrix: null } }`;
    for (const name of ['photo.avif', 'photo.heic', 'photo.jfif', 'photo.tif']) {
      const why = await p.evaluate(`(async (name) => { try { await __TAURI_INTERNALS__.invoke('save_image_copy', ${edit(`copy of ${name}.jpg`)}); return ''; } catch (e) { return String(e); } })('${name}')`);
      check(`types: a copy of ${name} is saved`, !why && statSync(`${folder}/copy of ${name}.jpg`).size > 1000, why);
    }
    const served = (file) => p.evaluate(`fetch('http://picture.localhost/' + encodeURIComponent(${JSON.stringify(resolve(file))})).then((r) => r.status, () => 0)`);
    const answers = [await served(`${folder}/photo.tif`), await served('fixtures/types/photo.tif'), await served('package.json')];
    p.errors.length = 0; // refused requests are logged
    check('types: only opened folders are served', answers.join() === '200,404,404', answers.join());
    finish(p, 'types image');

    const q = await open(`${folder}/bad.heic`);
    check('types: a photo Windows cannot decode is explained', (await q.waitFor(`document.querySelector('.broken')?.textContent`)).includes('HEVC Video Extensions'));
    // The next one to the right goes missing while its neighbour is on screen
    for (let i = 0; i < 12 && !(await q.text('header')).startsWith('odd.tif'); i++) { await q.key('ArrowRight'); await sleep(200); }
    check('types: a TIFF Windows cannot decode is explained', (await q.waitFor(`document.querySelector('.broken')?.textContent`)).includes('this kind of TIFF'));
    await q.key('ArrowRight');
    await q.waitFor(`document.querySelector('img.photo')?.alt === 'photo.avif' && document.querySelector('img.photo').naturalWidth`);
    rmSync(`${folder}/photo.heic`);
    await q.key('ArrowRight');
    check('types: a photo deleted elsewhere is explained', (await q.waitFor(`document.querySelector('.broken')?.textContent`)).includes('no longer there'), await q.text('header'));
    await q.key('ArrowRight');
    await q.waitFor(`document.querySelector('img.photo')?.alt === 'photo.ico'`);
    await sleep(400);
    check('types: it leaves the filmstrip', !(await q.evaluate(`!!document.querySelector('.strip [aria-label="photo.heic"]')`)));
    finish(q, 'types missing');
  },

  /** Undo, redo and reset in the photo editor. */
  async undo() {
    copyFileSync('fixtures/images/IMG_2041.jpg', `${work}/undo me.jpg`);
    const p = await open(`${work}/undo me.jpg`);
    await p.waitFor(`document.querySelector('img.photo')?.naturalWidth > 0`);
    await p.key('e');
    await p.waitFor(`document.querySelector('.crop')`);
    const state = () => p.evaluate(`[...document.querySelectorAll('.field input, input[type=range]')].map((i) => i.value).join()`);
    const ctrl = (key) => p.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', ctrlKey: true }))`);
    const start = await state();
    await p.button('1:1');
    await sleep(450);
    const square = await state();
    const slider = await p.box('input[type=range]');
    await p.drag([slider.x + slider.w / 2, slider.y + slider.h / 2], [slider.x + slider.w * 0.8, slider.y + slider.h / 2], 12);
    await sleep(450);
    const bright = await state();
    await p.press('Rotate');
    await p.press('Undo'); // at once, before the turn counts as finished
    await sleep(100);
    check('undo: takes back the turn alone', (await state()) === bright && bright !== square, `${square} / ${bright} / ${await state()}`);
    await ctrl('z');
    await sleep(100);
    check('undo: a whole drag is one step', (await state()) === square);
    await ctrl('z');
    await sleep(500);
    check('undo: back to the start', (await state()) === start && (await p.evaluate(`document.querySelector('[aria-label="Undo"]').disabled`)));
    await ctrl('y');
    await ctrl('y');
    await sleep(100);
    check('undo: redo', (await state()) === bright);
    await shot('edit-undo');
    await p.button('Reset');
    await sleep(100);
    check('undo: reset', (await state()) === start);
    await ctrl('z');
    await sleep(100);
    check('undo: reset can be undone', (await state()) === bright);
    await p.button('Reset');
    await sleep(400);
    await p.key('Escape');
    await p.waitFor(`document.querySelector('.strip')`, 1500).then(() => check('undo: nothing to discard after a reset', true), () => check('undo: nothing to discard after a reset', false));
    finish(p, 'undo');
  },

  /** Full screen, fitting, saving a few pages, a page as a picture, and where a search starts. */
  async excerpt() {
    copyFileSync('fixtures/pdf/Lab 05 report.pdf', `${work}/excerpt.pdf`);
    const original = readFileSync(`${work}/excerpt.pdf`);
    const p = await open(`${work}/excerpt.pdf`);
    await p.waitFor(`document.querySelectorAll('.textLayer span').length > 5`);
    const press = (key, more = {}) => p.evaluate(`dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', ...${JSON.stringify(more)} }))`);
    const page = () => p.text('.count');
    const inside = () => p.evaluate(`(() => { const a = document.querySelector('.area').getBoundingClientRect(); return [...document.querySelectorAll('.page')].map((e) => e.getBoundingClientRect()).filter((r) => r.top >= a.top - 1 && r.bottom <= a.bottom + 1).length; })()`);

    const zoom = await p.text('.percent');
    await press('w');
    await sleep(200);
    const width = await p.text('.percent');
    if (width === zoom) await press('w'); else { await press('w'); }
    await sleep(500);
    check('excerpt: the whole page fits', (await inside()) === 1 && parseInt(await p.text('.percent')) < parseInt(width), `${zoom}, ${width}, ${await p.text('.percent')}`);
    await press('w');
    await sleep(300);

    for (let i = 0; i < 2; i++) await press('PageDown');
    await p.waitFor(`document.querySelector('.count').textContent === 'Page 3 of 9'`);
    const before = [await page(), await p.text('.percent')].join();
    await press('F11');
    await sleep(1300);
    check('excerpt: full screen shows one whole page', (await inside()) === 1 && !(await p.evaluate(`!!document.querySelector('header, .bar') || document.querySelector('nav').offsetWidth > 0`)));
    await shot('pdf-full');
    await press('ArrowRight');
    await sleep(600);
    check('excerpt: arrow turns the page', (await inside()) === 1 && (await p.evaluate(`[...document.querySelectorAll('.textLayer')].some((t) => t.getBoundingClientRect().top >= 0 && t.textContent.includes('Section 4'))`)));
    await press('ArrowLeft');
    await sleep(300);
    await press('Escape');
    await p.waitFor(`document.querySelector('.bar')`);
    await sleep(1200);
    check('excerpt: back where it was', [await page(), await p.text('.percent')].join() === before, `${before} / ${[await page(), await p.text('.percent')].join()}`);

    await press('S', { ctrlKey: true, shiftKey: true });
    await p.waitFor(`document.activeElement?.closest('dialog[open]')`);
    await p.send('Input.insertText', { text: '12' });
    await sleep(100);
    check('excerpt: a page that is not there is refused', await p.evaluate(`document.querySelector('dialog[open] .main').disabled`));
    await p.evaluate(`document.activeElement.select()`);
    await p.send('Input.insertText', { text: '2-3, 7' });
    await sleep(100);
    await shot('pdf-pages');
    await p.key('Enter');
    check('excerpt: save dialog', (await win('accept')) === 'accepted');
    await p.waitFor(`/^(Saved|Could|Pick)/.test(document.querySelector('.wrap[role=status] span')?.textContent ?? '')`, 20000);
    const made = `${work}/excerpt some pages.pdf`;
    const doc = existsSync(made) && (await PDFDocument.load(readFileSync(made)));
    check('excerpt: three pages in a new file', doc && doc.getPageCount() === 3 && readFileSync(`${work}/excerpt.pdf`).equals(original), await p.text('.wrap[role=status] span'));
    check('excerpt: nothing counts as unsaved', !(await p.text('header')).includes('edited'));

    await sleep(3200);
    await p.click('.more');
    await sleep(200);
    await shot('pdf-menu');
    await p.button('Save page 3 as a picture...');
    check('excerpt: picture dialog', (await win('accept')) === 'accepted');
    await p.waitFor(`/^(Saved|Could|Pick)/.test(document.querySelector('.wrap[role=status] span')?.textContent ?? '')`, 20000);
    const png = existsSync(`${work}/excerpt page 3.png`) && readFileSync(`${work}/excerpt page 3.png`);
    check('excerpt: the picture is sharp enough to read', png && png.readUInt32BE(16) > 1500, png && `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`);

    await press('PageDown');
    await sleep(300);
    await press('f', { ctrlKey: true });
    await p.waitFor(`document.activeElement?.placeholder === 'Search'`);
    await p.send('Input.insertText', { text: 'section' });
    await p.waitFor(`document.querySelector('.hit.now')`, 5000);
    await sleep(400);
    const first = await p.text('.search output');
    check('excerpt: search starts on this page', (await page()) === 'Page 4 of 9' && !first.startsWith('1 of'), `${first}, ${await page()}`);
    await p.key('Enter');
    await sleep(200);
    check('excerpt: Enter goes to the very next match', parseInt(await p.text('.search output')) === parseInt(first) + 1, await p.text('.search output'));
    await p.key('Escape');

    // Two lines of a page that lies on its side must not become one block
    await p.evaluate(`document.querySelector('nav .list').scrollTop = 0`);
    await sleep(300);
    await p.click('[aria-label="Page 1"]');
    await p.press('Rotate page');
    await sleep(700);
    await p.button('Highlight');
    const [one, two] = await p.evaluate(`(() => { const r = [...document.querySelectorAll('.textLayer')][0].querySelectorAll('span'); return [...r].map((e) => e.getBoundingClientRect()).filter((b) => b.height > 60 && b.width > 4).slice(1, 3).map((b) => ({ x: b.x, y: b.y, w: b.width, h: b.height })); })()`);
    await p.drag([one.x + one.w / 2, one.y + 3], [two.x + two.w / 2, two.y + 200], 12);
    await p.waitFor(`document.querySelectorAll('.under path').length > 0`);
    const strips = await p.evaluate(`[...document.querySelectorAll('.under path')].map((e) => { const b = e.getBoundingClientRect(); return [b.width, b.height, (e.getAttribute('d').match(/M/g) ?? []).length].map(Math.round); })`);
    await shot('pdf-turned');
    const [name, box] = await p.evaluate(`(() => { const s = [...document.querySelectorAll('.textLayer')][0].firstElementChild.getBoundingClientRect(), c = document.querySelector('.page canvas').getBoundingClientRect(); return [[s.x - c.x, s.y - c.y], [c.width, c.height]]; })()`);
    check('excerpt: the first line is at the right edge of a turned page', name[0] > box[0] * 0.8 && name[1] < box[1] * 0.3, [...name, ...box].map(Math.round).join());
    check('excerpt: highlight on a turned page', strips.length === 2 && strips.every(([w, h]) => h > w * 3), JSON.stringify(strips));
    await p.drag([two.x + two.w / 2, two.y + 260], [60, two.y + 300], 12);
    await sleep(300);
    check('excerpt: a highlight may end outside the page', (await p.evaluate(`document.querySelectorAll('.under path').length`)) > 2);
    await p.key('Escape');

    await p.click('[aria-label="Page 2"]');
    await p.press('Rotate page');
    await p.waitFor(`document.querySelector('.annotationLayer input[type=text]')`);
    await sleep(700);
    const field = await p.evaluate(`(() => { const b = document.querySelector('.annotationLayer input[type=text]').getBoundingClientRect(); return [b.width, b.height].map(Math.round); })()`);
    check('excerpt: form fields turn with the page', field[1] > field[0], field.join('x'));
    finish(p, 'excerpt');
  },

  async locked() {
    copyFileSync('fixtures/pdf/locked.pdf', `${work}/locked.pdf`);
    const l = await open(`${work}/locked.pdf`);
    await l.waitFor(`document.querySelector('dialog[open] input[type=password]')`);
    await l.click('input[type=password]');
    await l.send('Input.insertText', { text: 'wrong' });
    await l.key('Enter');
    await l.waitFor(`document.body.textContent.includes('did not work')`);
    await l.send('Input.insertText', { text: 'open' });
    await l.key('Enter');
    await l.waitFor(`document.querySelectorAll('.textLayer span').length > 5`);
    check('pdf: locked file opens with its password', true);
    finish(l, 'pdf locked');
  },
};

/** Keeps the sheets on the page instead of opening the print window. */
const stubPrint = (p) => p.evaluate(`URL.revokeObjectURL = () => {}; window.print = () => { document.body.append(document.querySelector('.print').cloneNode(true)); window.printed = true; setTimeout(() => dispatchEvent(new Event('afterprint'))); }`);
/** What reaches the paper: "wide" or "tall" for every sheet. */
async function paper(p, name) {
  await p.waitFor(`document.querySelectorAll('.print').length === 1 && [...document.querySelectorAll('.print img')].every((i) => i.complete && i.naturalWidth)`);
  const { data } = await p.send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
  const bytes = Buffer.from(data, 'base64');
  writeFileSync(`${shots}/print-${name}.pdf`, bytes);
  await p.evaluate(`document.querySelector('.print').remove()`);
  return (await PDFDocument.load(bytes)).getPages().map((page) => (page.getWidth() > page.getHeight() ? 'wide' : 'tall'));
}
/** Items are [title, page, children, points from the bottom]. */
function addOutline(doc, items) {
  const { context } = doc;
  const fill = (parent, list) => {
    const refs = list.map(() => context.nextRef());
    list.forEach(([title, page, inner = [], top], i) => {
      const node = context.obj({
        Title: PDFString.of(title), Parent: parent, ...(i && { Prev: refs[i - 1] }), ...(refs[i + 1] && { Next: refs[i + 1] }),
        Dest: top ? [doc.getPage(page).ref, PDFName.of('XYZ'), null, top, null] : [doc.getPage(page).ref, PDFName.of('Fit')],
      });
      context.assign(refs[i], node);
      if (inner.length) link(node, fill(refs[i], inner));
    });
    return refs;
  };
  const link = (node, refs) => ['First', 'Last', 'Count'].forEach((k, i) => node.set(PDFName.of(k), context.obj([refs[0], refs.at(-1), refs.length][i])));
  const root = context.obj({ Type: 'Outlines' });
  const ref = context.register(root);
  link(root, fill(ref, items));
  doc.catalog.set(PDFName.of('Outlines'), ref);
}
/** An earlier run may have left a PDF on a later page. */
async function forgetPlaces() {
  app = spawn(exe, [], { env });
  const p = await connect();
  seen.add(p.page.id);
  // The tests share the profile of the installed app, so what was there comes back afterwards
  const mine = await p.evaluate(`['library', 'guide', 'forget', 'comic-view'].map((k) => [k, localStorage.getItem(k)])`);
  await p.evaluate(`['pdf-pages', 'forget', 'comic-view', 'comic-page'].forEach((k) => localStorage.removeItem(k))`);
  await p.click('[aria-label="Close"]');
  await once(app, 'exit');
  return mine;
}
async function restore(mine) {
  const p = await openEmpty();
  await p.evaluate(`${JSON.stringify(mine)}.forEach(([k, v]) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)))`);
  await sleep(1500); // the profile is written a moment later
}

const mine = await forgetPlaces();
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(tests);
for (const name of wanted) {
  const started = Date.now();
  try {
    await quit();
    await tests[name]();
  } catch (e) {
    check(`${name}: run`, false, e.stack?.split('\n').slice(0, 1).concat(e.stack.split('\n').filter((l) => l.includes('test-app'))).join(' '));
    if (app) await shot(`${name}-failed`).catch(() => {});
  }
  console.log(`     ${basename(name)} took ${((Date.now() - started) / 1000).toFixed(1)} s`);
}
await restore(mine).catch((e) => console.log('could not restore the profile:', e.message));
console.log(failed ? `${failed} failed` : 'all passed');
await quit();
process.exitCode = failed ? 1 : 0;
setTimeout(() => process.exit(), 500);
