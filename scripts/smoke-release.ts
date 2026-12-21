import { Database } from 'bun:sqlite';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const binary = process.argv[2];
const manifest = await Bun.file('manifest.json').json();
if (!binary)
  throw new Error('Usage: bun scripts/smoke-release.ts /path/to/sharkord-linux-x64-v0.0.35');
const digest = createHash('sha256')
  .update(
    await Bun.file(binary)
      .arrayBuffer()
      .then((b) => Buffer.from(b)),
  )
  .digest('hex');
if (digest !== '54682085034cf36d697cd879a83c29951cfbd0252ecb5e0ca948b0805c9da1a2')
  throw new Error('Not the verified v0.0.35 Linux x64 release binary');
const data = await mkdtemp(join(tmpdir(), 'temporary-channels-smoke-'));
try {
  await mkdir(`${data}/plugins/temporary-channels`, { recursive: true, mode: 0o700 });
  const unpack = Bun.spawn(
    [
      'tar',
      '-xzf',
      `dist/${manifest.id}-${manifest.version}.tar.gz`,
      '-C',
      `${data}/plugins/temporary-channels`,
    ],
    { stdout: 'inherit', stderr: 'inherit' },
  );
  if ((await unpack.exited) !== 0) throw new Error('Failed to extract plugin archive');

  async function boot(expectPlugin: boolean, cleanupWindow = 0) {
    const child = Bun.spawn([resolve(binary!)], {
      env: {
        ...process.env,
        SHARKORD_DATA_PATH: data,
        SHARKORD_HOST: '127.0.0.1',
        SHARKORD_PORT: '15491',
        SHARKORD_WEBRTC_PORT: '15492',
        SHARKORD_DEBUG: 'true',
        SHARKORD_WEBRTC_ANNOUNCED_ADDRESS: '127.0.0.1',
        SHARKORD_WEBRTC_INTERNAL_ANNOUNCED_ADDRESS: '127.0.0.1',
      },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    let log = '';
    let ready = false;
    let stopping: ReturnType<typeof setTimeout> | undefined;
    let hardStop: ReturnType<typeof setTimeout> | undefined;
    const timeout = setTimeout(() => child.kill('SIGKILL'), 30000);
    const read = async (stream: ReadableStream<Uint8Array>) => {
      const decoder = new TextDecoder();
      for await (const chunk of stream) {
        log += decoder.decode(chunk);
        if (!ready && log.includes('Interface:')) {
          ready = true;
          // A single real-time grace window exercises the real startup cleanup
          // timers; there is no occupancy or database polling.
          stopping = setTimeout(() => {
            child.kill('SIGTERM');
            hardStop = setTimeout(() => child.kill('SIGKILL'), 3000);
          }, cleanupWindow);
        }
      }
    };
    try {
      await Promise.all([read(child.stdout), read(child.stderr), child.exited]);
    } finally {
      clearTimeout(timeout);
      if (stopping) clearTimeout(stopping);
      if (hardStop) clearTimeout(hardStop);
      if (child.exitCode === null) {
        child.kill('SIGKILL');
        await child.exited;
      }
    }
    // Logs contain the first-run owner token. Never print or retain raw logs.
    if (!ready)
      throw new Error(
        'Released host failed to reach readiness (raw logs intentionally suppressed)',
      );
    if (expectPlugin && !log.includes(`Plugin loaded: ${manifest.id}@v${manifest.version}`))
      throw new Error('Released host did not load the plugin (raw logs intentionally suppressed)');
  }
  await boot(false);
  const db = new Database(`${data}/db.sqlite`);
  db.run('UPDATE settings SET enable_plugins = 1');
  db.run(
    "INSERT INTO plugin_data (plugin_id, enabled, settings) VALUES ('temporary-channels', 1, '{}') ON CONFLICT(plugin_id) DO UPDATE SET enabled = 1",
  );
  db.close();
  await boot(true);
  const check = new Database(`${data}/db.sqlite`, { readonly: true });
  const loaded = check
    .query("SELECT version FROM plugin_data WHERE plugin_id = 'temporary-channels'")
    .get() as { version: string };
  check.close();
  if (loaded.version !== manifest.version)
    throw new Error('Loaded plugin version was not persisted');
  const seed = new Database(`${data}/db.sqlite`);
  const category = seed
    .query(
      "INSERT INTO categories (name, position, created_at) VALUES ('Smoke', 90, ?) RETURNING id",
    )
    .get(Date.now()) as { id: number };
  const insert = seed.query(
    "INSERT INTO channels (name, type, position, category_id, created_at) VALUES (?, 'VOICE', ?, ?, ?) RETURNING id",
  );
  const tracked = insert.get('Tracked smoke', 90, category.id, Date.now()) as { id: number };
  const untracked = insert.get('Untracked smoke', 91, category.id, Date.now()) as { id: number };
  const record = {
    id: tracked.id,
    owner: 1,
    category: category.id,
    name: 'Tracked smoke',
    number: 1,
    createdAt: Date.now(),
    emptySince: Date.now(),
    limit: 0,
    passwordVersion: 0,
  };
  seed.run(
    "INSERT INTO plugin_storage (plugin_id, key, value, updated_at) VALUES ('temporary-channels', ?, ?, ?)",
    [`track:${tracked.id}`, JSON.stringify(record), Date.now()],
  );
  seed.close();
  await boot(true, 250);
  const reconciled = new Database(`${data}/db.sqlite`, { readonly: true });
  if (reconciled.query('SELECT id FROM channels WHERE id = ?').get(tracked.id))
    throw new Error('Real released-host startup did not delete the empty tracked channel');
  if (!reconciled.query('SELECT id FROM channels WHERE id = ?').get(untracked.id))
    throw new Error('Real released-host startup touched an untracked channel');
  if (
    reconciled
      .query("SELECT key FROM plugin_storage WHERE plugin_id = 'temporary-channels' AND key = ?")
      .get(`track:${tracked.id}`)
  )
    throw new Error('Real released-host startup left a stale track');
  reconciled.close();
  console.log(`PASS: official Sharkord v0.0.35 binary loaded ${manifest.id}@${manifest.version}.`);
  console.log(
    'PASS: real cold-boot reconciliation deleted the tracked empty voice channel and preserved the untracked channel.',
  );
} finally {
  if (process.env.KEEP_SMOKE_DATA === '1') console.log('Isolated smoke data:', data);
  else await rm(data, { recursive: true, force: true });
}
