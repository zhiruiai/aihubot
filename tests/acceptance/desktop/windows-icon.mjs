import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { NtExecutable, NtExecutableResource, Resource } from 'resedit';
import sharp from 'sharp';

async function verifyIconResources(executable, artwork) {
  const pe = NtExecutable.from(await readFile(executable));
  const { entries } = NtExecutableResource.from(pe);
  const groups = Resource.IconGroupEntry.fromEntries(entries);
  assert.equal(groups.length, 1, 'Explorer must have one application icon group to select');
  const group = groups[0];
  const frames = group.getIconItemsFromEntries(entries);
  const sizes = frames.map(({ width }) => width || 256).sort((a, b) => a - b);
  assert.deepEqual(sizes, [16, 32, 48, 64, 128, 256], 'Incomplete Windows icon size set');
  for (const frame of frames) {
    const size = frame.width || 256;
    const { data, info } = await sharp(Buffer.from(frame.bin))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height], [size, size]);
    const expected = await sharp(artwork).resize(size, size).ensureAlpha().raw().toBuffer();
    assert.ok(data.equals(expected), `The ${size}px PE icon frame must match the orca artwork`);
  }
}

export async function verifyWindowsIcon(executable, artwork) {
  await verifyIconResources(executable, artwork);
  // Electron's getFileIcon can return a generic EXE image even for a valid PE icon.
  // ExtractAssociatedIcon asks the Windows shell for the concrete executable's icon.
  const png = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      [
        "$ErrorActionPreference = 'Stop'",
        'Add-Type -AssemblyName System.Drawing',
        '$icon = [System.Drawing.Icon]::ExtractAssociatedIcon($env:AIHUBOT_TEST_ICON_EXE)',
        '$bitmap = $icon.ToBitmap()',
        '$stream = [System.IO.MemoryStream]::new()',
        '$bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)',
        '$stream.WriteTo([Console]::OpenStandardOutput())',
      ].join('\n'),
    ],
    {
      env: { ...process.env, AIHUBOT_TEST_ICON_EXE: executable },
      timeout: 15_000,
      windowsHide: true,
    },
  );
  const pixels = (image) =>
    image.resize(32, 32).flatten({ background: '#fff' }).removeAlpha().raw().toBuffer();
  const actual = await pixels(sharp(png));
  const expected = await pixels(sharp(artwork));
  // The native shell can resample at the user's display scale.
  const delta = actual.reduce((sum, value, index) => sum + Math.abs(value - expected[index]), 0);
  const error = delta / expected.length;
  assert.ok(error < 12, `Windows must show the orca for this executable (mean error ${error})`);
}
