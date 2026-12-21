import { mkdir, mkdtemp, copyFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { PLUGIN_SDK_VERSION } from '../vendor/packages/shared/src/plugins/manifest';

const manifest = await Bun.file('manifest.json').json();
const pkg = await Bun.file('package.json').json();
if (manifest.sdkVersion !== PLUGIN_SDK_VERSION)
  throw new Error(`Manifest must target the vendored Sharkord SDK v${PLUGIN_SDK_VERSION}`);
if (pkg.version !== manifest.version) throw new Error('Package and manifest versions must match');
const filename = `${manifest.id}-${manifest.version}.tar.gz`;
const staging = await mkdtemp('.temporary-channels-build-');
try {
  for (const part of ['server', 'client']) {
    const result = await Bun.build({
      entrypoints: [`src/${part}/index.${part === 'client' ? 'tsx' : 'ts'}`],
      outdir: join(staging, part),
      target: part === 'client' ? 'browser' : 'bun',
      format: 'esm',
      minify: false,
    });
    if (!result.success) throw new AggregateError(result.logs, `Build failed: ${part}`);
  }
  await copyFile('manifest.json', join(staging, 'manifest.json'));
  await copyFile('LICENSE', join(staging, 'LICENSE'));
  await copyFile('THIRD_PARTY_NOTICES.md', join(staging, 'THIRD_PARTY_NOTICES.md'));
  const packagePath = join(staging, 'package.tar.gz');
  const packaging = Bun.spawn(
    [
      'tar',
      '-czf',
      packagePath,
      '-C',
      staging,
      'manifest.json',
      'server/index.js',
      'client/index.js',
      'LICENSE',
      'THIRD_PARTY_NOTICES.md',
    ],
    { stdout: 'inherit', stderr: 'inherit' },
  );
  if ((await packaging.exited) !== 0) throw new Error('Failed to create plugin archive');
  await mkdir('dist', { recursive: true });
  await copyFile(packagePath, join('dist', filename));
  // dist is exclusively build output. Remove old versions and unpacked bundles
  // only after the new archive has been successfully created and copied.
  for (const entry of await readdir('dist')) {
    if (entry !== filename) await rm(join('dist', entry), { recursive: true, force: true });
  }
  console.log(`Package: dist/${filename}`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
