// Puts libmpv and its wrapper into src-tauri/lib. The versions are pinned and checked by hash.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Upstream removes old builds after a while, so a copy is kept with the Jhalak release
const mirror = 'https://github.com/Abudora-0/Jhalak/releases/download/v1.0.0/';
const parts = [
  {
    base: 'https://github.com/zhongfly/mpv-winbuild/releases/download/2026-12-22-af4a2cd749/',
    name: 'mpv-dev-lgpl-x86_64-20261222-git-af4a2cd749.7z',
    sha256: '3d9ce512900fa2978c2f928c2fc457ffc6f65ca40ac0fc57b377847386d75771',
    dll: 'libmpv-2.dll',
  },
  {
    base: 'https://github.com/nini22P/libmpv-wrapper/releases/download/v0.1.1/',
    name: 'libmpv-wrapper-windows-x86_64.zip',
    sha256: 'd2ff8b2edcd34d2968e544adaa915e5e5c48eb1a0995945005269c2af119a492',
    dll: 'bin/libmpv-wrapper.dll',
  },
];

async function download({ base, name }) {
  for (const from of [base, mirror]) {
    const reply = await fetch(from + name);
    if (reply.ok) return Buffer.from(await reply.arrayBuffer());
  }
  throw new Error(`${name} could not be downloaded`);
}

const lib = 'src-tauri/lib';
const temp = await mkdtemp(join(tmpdir(), 'jhalak-mpv-'));
await mkdir(lib, { recursive: true });
try {
  for (const part of parts) {
    const bytes = await download(part);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (hash !== part.sha256) throw new Error(`${part.name} does not match its known hash`);
    const archive = join(temp, part.name);
    await writeFile(archive, bytes);
    // The tar that ships with Windows also opens 7z and zip
    execFileSync(join(process.env.SystemRoot, 'System32/tar.exe'), ['-xf', archive, '-C', temp, part.dll]);
    await copyFile(join(temp, part.dll), join(lib, part.dll.split('/').pop()));
    console.log(`${part.dll} ready`);
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
