// Writes public/licences.txt: the licences of everything that ships in the app.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n').trim();
const manifest = (folder) => JSON.parse(read(join(folder, 'package.json')));

// The nearest node_modules above [from] that holds the package, as Node resolves it
function find(name, from) {
  for (let folder = from; folder.startsWith(web); folder = dirname(folder)) {
    const found = join(folder, 'node_modules', name);
    if (existsSync(join(found, 'package.json'))) return found;
  }
  return null;
}

const packages = new Map();
function collect(folder) {
  for (const name of Object.keys(manifest(folder).dependencies ?? {})) {
    const found = find(name, folder);
    if (found && !packages.has(found)) {
      packages.set(found, manifest(found));
      collect(found);
    }
  }
}
collect(web);

const block = (title, text) => `${'='.repeat(40)}\n${title}\n${'='.repeat(40)}\n\n${text}\n`;

const parts = [...packages]
  .sort(([, a], [, b]) => a.name.localeCompare(b.name))
  .map(([folder, { name, version, license }]) => {
    const texts = readdirSync(folder).filter((file) => /^(licen[cs]e|copying|notice|ofl)/i.test(file));
    const text = texts.map((file) => read(join(folder, file))).join('\n\n') || `Licence: ${license}`;
    return block(`${name} ${version}`, text);
  });

const android = block(
  'AndroidX, AndroidX Media3, Guava, Kotlin',
  `Copyright The Android Open Source Project, Google LLC and JetBrains s.r.o.
Licensed under the Apache License, Version 2.0, printed below.

${read(join(web, 'node_modules/pdfjs-dist/LICENSE'))}`,
);

const own = block('Jhalak', read(join(web, '../../LICENSE')));

mkdirSync(join(web, 'public'), { recursive: true });
writeFileSync(join(web, 'public/licences.txt'), ['Jhalak uses the parts below. Each keeps its own licence.\n', own, ...parts, android].join('\n'));
console.log(`licences.txt: ${packages.size} packages`);
