import assert from 'node:assert/strict';
import { access, open, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktopProductName } from '../../scripts/publishing/package-names.mjs';
import { verifyWindowsIcon } from './desktop/windows-icon.mjs';
import { verifyWindowStartup } from './desktop/window-startup.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const output = join(root, 'release', 'client');

async function verifyWindowsExecutable(path) {
  const file = await open(path);
  try {
    const dos = Buffer.alloc(64);
    assert.equal((await file.read(dos, 0, dos.length, 0)).bytesRead, dos.length);
    assert.equal(dos.toString('ascii', 0, 2), 'MZ');
    const position = dos.readUInt32LE(60);
    assert.ok(position >= dos.length && position < 1024 * 1024, 'Invalid PE header offset');
    const pe = Buffer.alloc(94);
    assert.equal((await file.read(pe, 0, pe.length, position)).bytesRead, pe.length);
    assert.equal(pe.readUInt32LE(0), 0x4550, 'Missing PE signature');
    assert.equal(pe.readUInt16LE(4), 0x8664, 'Windows executable must be x64');
    assert.equal(pe.readUInt16LE(24), 0x20b, 'Windows executable must be PE32+');
    assert.equal(pe.readUInt16LE(92), 2, 'Windows executable must use the GUI subsystem');
  } finally {
    await file.close();
  }
}

async function main() {
  assert.equal(process.platform, 'win32', 'Run this smoke test on native Windows');
  assert.equal(process.arch, 'x64', 'Run this smoke test using x64 Node');
  const source = JSON.parse(await readFile(join(root, 'desktop', 'package.json'), 'utf8'));
  const product = desktopProductName(source);
  const bundleName = product + '-win32-x64';
  const bundle = join(output, bundleName);
  const executable = join(bundle, product + '.exe');
  const manifest = JSON.parse(await readFile(join(output, 'manifest-win32-x64.json'), 'utf8'));
  assert.equal(manifest.name, product);
  assert.equal(manifest.bundleId, 'com.openbot.client');
  assert.equal(manifest.platform, 'win32');
  assert.equal(manifest.arch, 'x64');
  assert.equal(manifest.version, process.env.RELEASE_VERSION || source.version);
  assert.equal(manifest.serviceIncluded, false);
  assert.deepEqual(manifest.bundles, [bundleName]);
  // Electron owns its native dependency layout. The startup check verifies that
  // the executable can load those dependencies and open this packaged app.
  await access(join(bundle, 'resources', 'app.asar'));
  await verifyWindowsExecutable(executable);
  await verifyWindowsIcon(executable, join(root, 'web/public/favicon.svg'));
  await verifyWindowStartup(executable, manifest.version, product);
  console.log(
    'Windows x64 package opened, changed language, and connected to a fixture workspace.',
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
