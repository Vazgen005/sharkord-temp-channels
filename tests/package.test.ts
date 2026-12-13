import { expect, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dir, '..');

test('build produces only a versioned installable archive with complete license notices', async () => {
  const result = Bun.spawnSync([process.execPath, 'scripts/build.ts'], {
    cwd: root,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) throw new Error(new TextDecoder().decode(result.stderr));

  const manifest = await Bun.file(join(root, 'manifest.json')).json();
  const pkg = await Bun.file(join(root, 'package.json')).json();
  expect(pkg.version).toBe(manifest.version);
  expect(pkg.license).toBe('GPL-3.0-only');

  const filename = `${manifest.id}-${manifest.version}.tar.gz`;
  expect(await readdir(join(root, 'dist'))).toEqual([filename]);
  const archive = join(root, 'dist', filename);
  const listing = Bun.spawnSync(['tar', '-tzf', archive], { stdout: 'pipe', stderr: 'pipe' });
  expect(listing.exitCode).toBe(0);
  expect(new TextDecoder().decode(listing.stdout).trim().split('\n').sort()).toEqual(
    [
      'manifest.json',
      'server/index.js',
      'client/index.js',
      'LICENSE',
      'THIRD_PARTY_NOTICES.md',
    ].sort(),
  );
  for (const filename of ['manifest.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    const extracted = Bun.spawnSync(['tar', '-xOf', archive, filename], {
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(extracted.exitCode).toBe(0);
    expect(new TextDecoder().decode(extracted.stdout)).toBe(
      await Bun.file(join(root, filename)).text(),
    );
  }
});
