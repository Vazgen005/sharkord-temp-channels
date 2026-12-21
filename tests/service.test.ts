import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Clock, Host, caller } from './host';
import { template, clean, registerSettings } from '../src/server/settings';
import { onLoad, onUnload } from '../src/server';
let clock: Clock;
let host: Host;
beforeEach(async () => {
  clock = new Clock();
  host = new Host();
  await host.start();
});
afterEach(async () => {
  await host.service.stop();
  clock.restore();
});
const advance = (ms: number) => clock.tick(ms, () => host.flush());

describe('channel lifecycle', () => {
  test('creation arms timer before a failed move, persists before push/move, never joined is deleted', async () => {
    host.failMove = true;
    const id = await host.create();
    const actions = host.calls.map((c) => c.action);
    expect(actions.indexOf('persist')).toBeLessThan(actions.indexOf('push'));
    expect(actions.indexOf('push')).toBeLessThan(actions.indexOf('move'));
    expect(host.messages).toHaveLength(0);
    await advance(9999);
    expect(host.channels.has(id)).toBe(true);
    await advance(1);
    expect(host.channels.has(id)).toBe(false);
    expect(host.service.tracks.size).toBe(0);
  });
  test('join cancels, leave restarts full delay; duplicate leaves do not rearm', async () => {
    const id = await host.create();
    await advance(20000);
    expect(host.channels.has(id)).toBe(true);
    expect((await host.service.list(1))[0]!.secondsEmpty).toBe(-1);
    host.leave(1);
    await host.flush();
    await advance(5000);
    await host.service.left(1, id);
    expect((await host.service.list(1))[0]!.secondsEmpty).toBe(5);
    await advance(4999);
    expect(host.channels.has(id)).toBe(true);
    await advance(1);
    expect(host.channels.has(id)).toBe(false);
    await host.service.left(1, id);
    await host.service.deleteTracked(id);
    expect(host.calls.filter((c) => c.action === 'delete')).toHaveLength(1);
  });
  test('joining just before expiry cancels the creation timer', async () => {
    host.failMove = true;
    const id = await host.create();
    await advance(9999);
    host.join(2, id);
    await host.flush();
    await advance(50000);
    expect(host.channels.has(id)).toBe(true);
  });
  test('host occupancy independently blocks deletion at expiry and leaves no timer', async () => {
    host.failMove = true;
    const id = await host.create();
    host.occupancy.set(id, [2]); // Missed notification, host is authoritative.
    await advance(10000);
    expect(host.channels.has(id)).toBe(true);
    expect(clock.tasks.size).toBe(0);
    expect(host.service.tracks.get(id)!.people.has(2)).toBe(true);
  });
  test('bookkeeping independently blocks deletion even if host says empty', async () => {
    host.failMove = true;
    const id = await host.create();
    host.service.tracks.get(id)!.people.add(2);
    await advance(10000);
    expect(host.channels.has(id)).toBe(true);
    expect(clock.tasks.size).toBe(0);
  });
  test('unknown occupancy never means empty; retry is owned and cleared', async () => {
    host.failMove = true;
    const id = await host.create();
    host.failOccupancy = true;
    await advance(10000);
    expect(host.channels.has(id)).toBe(true);
    expect(clock.tasks.size).toBe(1);
    host.failOccupancy = false;
    await advance(1000);
    expect(host.channels.has(id)).toBe(false);
  });
  test('zero delay deletes on last leave through recheck', async () => {
    host.settings.delay = 0;
    const id = await host.create();
    await advance(0);
    expect(host.channels.has(id)).toBe(true);
    host.leave(1);
    await host.flush();
    await advance(0);
    expect(host.channels.has(id)).toBe(false);
  });
  test('per-channel delay wins, empty delay changes restart and default changes only affect new timers', async () => {
    const id = await host.create();
    await host.manage(id, 'delay', 4, 9);
    host.leave(1);
    await host.flush();
    await advance(3000);
    await host.manage(id, 'delay', 6, 9);
    host.settings.delay = 1;
    await advance(5999);
    expect(host.channels.has(id)).toBe(true);
    await advance(1);
    expect(host.channels.has(id)).toBe(false);
    const id2 = await host.create();
    host.leave(1);
    await host.flush();
    host.settings.delay = 20;
    await advance(1000);
    expect(host.channels.has(id2)).toBe(false);
  });
  test('never deletes untracked channels, and failed/already deleted deletions clean state', async () => {
    expect(await host.service.deleteTracked(1)).toBe(false);
    expect(host.channels.has(1)).toBe(true);
    const id = await host.create();
    host.channels.delete(id);
    await host.service.deleteTracked(id);
    expect(host.service.tracks.has(id)).toBe(false);
    const other = await host.create();
    host.failDelete = true;
    await expect(host.service.deleteTracked(other)).rejects.toThrow();
    expect(host.service.tracks.has(other)).toBe(false);
    expect(clock.tasks.size).toBe(0);
  });
  test('all timers are cleared on unload', async () => {
    host.failMove = true;
    await host.create();
    expect(clock.tasks.size).toBe(2); // deletion and pending lobby move
    await host.service.stop();
    expect(clock.tasks.size).toBe(0);
  });
});

describe('creation and management', () => {
  test('click creates and reuses without a voice session and checks lobby access on each request', async () => {
    const click = () => host.service.createFromClick(1, 1);
    expect(await host.service.visibleLobbies(1)).toEqual([1]);
    await expect(host.service.createFromClick(1, 99)).rejects.toThrow();
    host.channels.get(1).private = true;
    expect(await host.service.visibleLobbies(1)).toEqual([]);
    await expect(click()).rejects.toThrow();
    host.viewers.add('1:1');
    host.settings.roles = [99];
    await expect(click()).rejects.toThrow();
    expect(host.service.tracks.size).toBe(0);
    host.settings.roles = [];
    const room = await click();
    expect(await click()).toEqual(room);
    expect(host.messages).toHaveLength(0);
    expect(host.service.tracks.size).toBe(1);
    expect(host.occupancy.get(1)).toEqual([]);
    expect(host.calls.some((c) => c.action === 'move')).toBe(false);
    host.settings.reuse = false;
    await expect(click()).rejects.toThrow();
  });
  test('private click grants direct voice access only to the owner until transfer', async () => {
    host.settings.private = true;
    host.settings.transfer = true;
    const { channelId } = await host.service.createFromClick(1, 1);
    expect(host.viewers.has(`${channelId}:1`)).toBe(true);
    expect(host.viewers.has(`${channelId}:2`)).toBe(false);
    host.join(1, channelId);
    host.join(2, channelId);
    await host.flush();
    host.leave(1);
    await host.flush();
    expect(host.viewers.has(`${channelId}:1`)).toBe(false);
    expect(host.service.tracks.get(channelId)?.record.owner).toBe(2);
  });
  test('lowest free number reuses 1, renames cannot change numbering, final host name wins', async () => {
    host.settings.userCap = 0;
    host.settings.reuse = false;
    const a = await host.create();
    const b = await host.create(2);
    expect(host.service.tracks.get(a)!.record.number).toBe(1);
    expect(host.service.tracks.get(b)!.record.number).toBe(2);
    await host.manage(b, 'rename', 'Totally renamed', 2);
    await host.service.deleteTracked(a);
    host.rewrite = 'Extension name';
    const c = await host.create();
    expect(host.service.tracks.get(c)!.record.number).toBe(1);
    expect(host.service.tracks.get(c)!.record.name).toBe('Extension name');
  });
  test('voice then role gates, visible refusals rate limited, no category/channel created', async () => {
    host.deniedVoice.add(1);
    host.join(1, 1);
    await host.flush();
    expect(host.service.tracks.size).toBe(0);
    expect(host.messages[0][1]).toContain('voice');
    await host.service.create(1, 1);
    expect(host.messages).toHaveLength(1);
    host.deniedVoice.clear();
    host.settings.roles = [99];
    await advance(5000);
    await host.service.create(1, 1);
    expect(host.messages.at(-1)[1]).toContain('roles');
    expect(host.calls.filter((c) => c.action === 'create')).toHaveLength(0);
  });
  test('reuse precedes cap; duplicate lobby signals and parallel users cannot race caps or numbering', async () => {
    const id = await host.create();
    host.join(1, 1);
    host.emit('user:joined_voice', { userId: 1, channelId: 1 });
    await host.flush();
    expect(host.service.tracks.size).toBe(1);
    expect(host.occupancy.get(id)).toContain(1);
    host.settings.reuse = false;
    host.join(1, 1);
    await host.flush();
    expect(host.service.tracks.size).toBe(1);
    expect(host.messages.at(-1)[1]).toContain('limit');
    host.settings.totalCap = 1;
    host.join(2, 1);
    await host.flush();
    expect(host.service.tracks.size).toBe(1);
  });
  test('creation cooldown is durable across reconnects and reloads; zero caps unlimited', async () => {
    host.settings = { ...host.settings, userCap: 0, totalCap: 0, reuse: false, cooldown: 30 };
    await host.create();
    host.join(1, 1);
    await host.flush();
    expect(host.service.tracks.size).toBe(1);
    await host.service.stop();
    await host.start();
    await host.service.create(1, 1);
    expect(host.service.tracks.size).toBe(1);
    await advance(30000);
    host.join(1, 1);
    await host.flush();
    expect(host.service.tracks.size).toBe(1);
    expect(host.calls.filter((c) => c.action === 'create')).toHaveLength(2);
  });
  test('a missed lobby move retries until the browser joins, even with zero delete delay', async () => {
    host.settings.delay = 0;
    host.deferMoves = true;
    const id = await host.create();
    await advance(500);
    expect(host.occupancy.get(1)).toContain(1);
    host.deferMoves = false;
    await advance(1000);
    expect(host.occupancy.get(id)).toContain(1);
    await advance(10000);
    expect(host.calls.filter((c) => c.action === 'move')).toHaveLength(3);
    expect(host.channels.has(id)).toBe(true);
    host.leave(1);
    await host.flush();
    await advance(0);
    expect(host.channels.has(id)).toBe(false);
  });
  test('reuse retries a missed move but never pulls the user out of another channel', async () => {
    const id = await host.create();
    host.deferMoves = true;
    host.join(1, 1);
    await host.flush();
    host.deferMoves = false;
    await advance(500);
    expect(host.occupancy.get(id)).toContain(1);
    host.deferMoves = true;
    host.join(1, 1);
    await host.flush();
    host.join(1, 99);
    host.deferMoves = false;
    await advance(5000);
    expect(host.occupancy.get(99)).toContain(1);
  });
  test('duplicate trigger cannot create twice while released move API waits for the browser', async () => {
    host.deferMoves = true;
    host.settings.userCap = 0;
    host.settings.reuse = false;
    await host.create();
    host.emit('user:joined_voice', { userId: 1, channelId: 1 });
    await host.flush();
    expect(host.calls.filter((c) => c.action === 'create')).toHaveLength(1);
    host.leave(1);
    host.join(1, 1);
    await host.flush();
    expect(host.calls.filter((c) => c.action === 'create')).toHaveLength(2);
    await advance(6000);
    const moves = host.calls.filter((c) => c.action === 'move');
    expect(moves.map((c) => c.args[1])).toEqual([10, 11, 11, 11, 11]);
  });
  test('target category re-resolves after settings change or category deletion', async () => {
    const id = await host.create();
    host.settings.category = 'Other';
    const b = await host.create(2);
    expect(host.service.tracks.get(b)!.record.category).not.toBe(
      host.service.tracks.get(id)!.record.category,
    );
    host.categories.delete(host.service.tracks.get(b)!.record.category);
    host.settings.userCap = 0;
    host.settings.reuse = false;
    const c = await host.create(3);
    expect(host.service.tracks.get(c)!.record.number).toBeGreaterThan(0);
  });
  test('every management operation checks caller ownership or live manager permissions', async () => {
    const id = await host.create();
    for (const operation of ['rename', 'limit', 'lock', 'password', 'delete']) {
      const response = await host.manage(id, operation, 'x', 2);
      expect(response.ok).toBe(false);
      if (!response.ok) expect(response.error).toContain('owner');
    }
    expect((await host.manage(id, 'rename', 'Manager edit', 9)).ok).toBe(true);
    host.managers.delete(9);
    expect((await host.manage(id, 'lock', true, 9)).ok).toBe(false);
    expect((await host.manage(id, 'rename', 'a')).ok).toBe(false);
    expect((await host.manage(id, 'rename', 'a'.repeat(28))).ok).toBe(false);
    expect((await host.manage(id, 'delay', 3601, 9)).ok).toBe(false);
    expect((await host.manage(id, 'limit', -1)).ok).toBe(false);
  });
  test('delete delay is admin-only, including forged owner requests and revoked plugin-admin access', async () => {
    const id = await host.create();
    for (const user of [1, 2]) {
      const result = await host.manage(id, 'delay', 20, user);
      expect(!result.ok && result.error).toContain('plugin administrator');
    }
    expect((await host.service.list(1))[0]!.canConfigureDelay).toBe(false);
    expect((await host.service.list(9))[0]!.canConfigureDelay).toBe(true);
    expect((await host.manage(id, 'delay', 20, 9)).ok).toBe(true);
    expect(host.service.tracks.get(id)!.record.delay).toBe(20);
    host.pluginAdmins.delete(9);
    expect((await host.manage(id, 'delay', 30, 9)).ok).toBe(false);
    expect(host.service.tracks.get(id)!.record.delay).toBe(20);
  });
  test('manual transfer is rejected; automatic owner-leave transfer remains configurable', async () => {
    const id = await host.create();
    host.join(2, id);
    await host.flush();
    host.join(3, id);
    await host.flush();
    for (const user of [1, 2, 9]) {
      const result = await host.manage(id, 'transfer', 3, user);
      expect(result.ok).toBe(false);
      expect(!result.ok && result.error).toBe('Invalid value.');
    }
    expect(host.service.tracks.get(id)!.record.owner).toBe(1);
    host.leave(1);
    await host.flush();
    expect(host.service.tracks.get(id)!.record.owner).toBe(2);
    host.settings.transfer = false;
    host.leave(2);
    await host.flush();
    expect(host.service.tracks.get(id)!.record.owner).toBe(2);
    expect(host.pushes.filter((p) => p.type === 'changed').length).toBeGreaterThan(3);
  });
  test('soft participant limit refuses with owner, moderator/plugin moves bypass', async () => {
    const id = await host.create();
    await host.manage(id, 'limit', 1);
    expect((await host.service.gate(2, id, false))?.reject).toContain('User 1');
    expect(await host.service.gate(2, id, true)).toBeUndefined();
  });
  test('private visibility never leaks into user/admin listing; protection is optional', async () => {
    const id = await host.create();
    await host.manage(id, 'lock', true);
    expect(await host.service.list(2)).toHaveLength(0);
    expect(await host.service.list(1)).toHaveLength(1);
    expect(await host.service.list(9)).toHaveLength(1);
    host.viewers.add(`${id}:2`);
    expect(await host.service.list(2)).toHaveLength(1);
    expect(await host.service.protect(2, id)).toBeUndefined();
    host.settings.protect = true;
    expect((await host.service.protect(2, id))?.reject).toContain('owner');
    expect(await host.service.protect(undefined, id)).toBeUndefined();
    expect(await host.service.protect(1, id)).toBeUndefined();
    expect(await host.service.protect(9, id)).toBeUndefined();
  });
});

describe('password authority', () => {
  const enter = (id: string | number, password: string, user = 2) =>
    host.service.answer(caller(user), () =>
      host.service.enqueue(() => host.service.enter(caller(user), id, password)),
    );
  test('hash only; plain join denied; owner, manager, existing member and moderator bypass', async () => {
    const id = await host.create();
    await host.manage(id, 'password', 'secret!');
    expect(JSON.stringify([...host.storage])).not.toContain('secret!');
    expect(JSON.stringify(await host.service.list(1))).not.toContain('passwordHash');
    expect(JSON.stringify(host.pushes)).not.toContain('secret!');
    expect((await host.service.gate(2, id, false))?.reject).toContain('password');
    expect(host.pushes.at(-1)).toEqual({ type: 'password', channelId: id, user: 2 });
    const pushes = host.pushes.length;
    await host.service.gate(2, id, false);
    expect(host.pushes).toHaveLength(pushes);
    for (const [user, moved] of [
      [1, false],
      [9, false],
      [2, true],
    ] as const)
      expect(await host.service.gate(user, id, moved)).toBeUndefined();
    host.join(2, id);
    await host.flush();
    expect(await host.service.gate(2, id, false)).toBeUndefined();
  });
  test('wrong password throttles per user/channel, correct password moves existing voice user by name', async () => {
    const id = await host.create();
    await host.manage(id, 'password', 's');
    expect((await enter(id, 'bad')).ok).toBe(false);
    const wait = await enter(id, 's');
    expect(!wait.ok && wait.error).toContain('1 seconds');
    await advance(1000);
    host.join(2, 1); // Do not drain: this would create a second temporary channel.
    const response = await enter(host.channels.get(id).name, 's');
    expect(response.ok && response.data.join).toBe(false);
    expect(host.occupancy.get(id)).toContain(2);
  });
  test('disconnected entry grants exactly once, expires, and is invalidated on change and clear', async () => {
    const id = await host.create();
    await host.manage(id, 'password', 's');
    const response = await enter(String(id), 's');
    expect(response.ok && response.data).toEqual({ channelId: id, join: true });
    expect(await host.service.gate(2, id, false)).toBeUndefined();
    expect((await host.service.gate(2, id, false))?.reject).toBeTruthy();
    await enter(id, 's');
    await advance(30000);
    expect((await host.service.gate(2, id, false))?.reject).toBeTruthy();
    await enter(id, 's');
    await host.manage(id, 'password', 'new');
    expect((await host.service.gate(2, id, false))?.reject).toBeTruthy();
    await enter(id, 'new');
    await host.manage(id, 'password', '');
    await host.manage(id, 'password', 's');
    expect((await host.service.gate(2, id, false))?.reject).toBeTruthy();
  });
  test('public channels cannot use password entry; private channels cannot be bypassed even with the password', async () => {
    const id = await host.create();
    expect((await enter(id, 'anything')).ok).toBe(false);
    await host.manage(id, 'password', 's');
    await host.manage(id, 'lock', true);
    host.viewers.add(`${id}:2`);
    const result = await enter(id, 's');
    expect(!result.ok && result.error).toContain('Private');
    host.deniedVoice.add(2);
    await host.manage(id, 'lock', false);
    expect((await enter(id, 's')).ok).toBe(false);
  });
  test('fallback after host clears a failed voice session grants the next join without another password', async () => {
    const id = await host.create();
    await host.manage(id, 'password', 's');
    host.occupancy.set(1, [2]);
    host.occupancy.set(1, []); // Released client leaves first.
    expect((await host.service.gate(2, id, false))?.reject).toBeTruthy();
    const response = await enter(id, 's');
    expect(response.ok && response.data.join).toBe(true);
    expect(await host.service.gate(2, id, false)).toBeUndefined();
  });
});

describe('restart and complete scenes', () => {
  test('startup drops orphans, deletes only empty tracked channels in a cancellable background batch', async () => {
    await host.service.stop();
    host.seed(20);
    host.seed(21);
    host.storage.set('track:404', { ...(host.storage.get('track:20') as object), id: 404 });
    host.occupancy.set(21, [2]);
    await host.start();
    expect(host.storage.has('track:404')).toBe(false);
    expect(host.channels.has(20)).toBe(true); // Startup returned before bulk deletion.
    await advance(0);
    expect(host.channels.has(20)).toBe(false);
    expect(host.channels.has(21)).toBe(true);
    expect(host.channels.has(1)).toBe(true);
    expect((await host.service.list(2))[0]!.secondsEmpty).toBe(-1);
    await host.service.stop();
    expect(clock.tasks.size).toBe(0);
  });
  test('startup continues elapsed empty timer when configured', async () => {
    await host.service.stop();
    host.settings.startupDelete = false;
    host.seed(20);
    await host.start();
    await advance(4999);
    expect(host.channels.has(20)).toBe(true);
    await advance(1);
    expect(host.channels.has(20)).toBe(false);
  });
  test('cold released-server boot loads plugins before voice runtimes: unknown occupancy is deferred safely', async () => {
    await host.service.stop();
    host.seed(20);
    host.seed(21);
    host.failOccupancy = true;
    await host.start();
    expect(host.channels.has(20)).toBe(true);
    host.failOccupancy = false;
    host.occupancy.set(21, [2]);
    await host.service.runtimeReady(20);
    await host.service.runtimeReady(21);
    await advance(0);
    expect(host.channels.has(20)).toBe(false);
    expect(host.channels.has(21)).toBe(true);
    expect(host.service.tracks.get(21)!.record.emptySince).toBeNull();
  });
  test('two users, two channels, signals, private filtered admin view, full cleanup', async () => {
    const a = await host.create();
    const b = await host.create(2);
    await host.manage(b, 'lock', true, 2);
    expect((await host.service.list(1)).map((c) => c.id)).toEqual([a]);
    expect(await host.service.list(9)).toHaveLength(2);
    host.leave(1);
    host.leave(2);
    await host.flush();
    await advance(10000);
    expect(host.service.tracks.size).toBe(0);
    expect(host.pushes.filter((p) => p.type === 'changed').length).toBeGreaterThanOrEqual(8);
    expect(host.channels.size).toBe(1);
  });
  test('released SDK adapter registers actions/hooks, localizes per caller, updates settings live', async () => {
    await host.service.stop();
    await onLoad(host.ctx);
    const list = await host.actions.get('list')(caller());
    expect(list.ok).toBe(true);
    expect(list.data.channels).toEqual([]);
    expect(typeof host.hooks.join).toBe('function');
    expect(typeof host.hooks.delete).toBe('function');
    const result = await host.actions.get('manage')(caller(2, 'ru'), {
      channel: 123,
      operation: 'delete',
    });
    expect(result.error).toContain('канал');
    const personalRussian = await host.actions.get('manage')(caller(2, 'en'), {
      channel: 123,
      operation: 'delete',
      locale: 'ru',
    });
    expect(personalRussian.error).toContain('канал');
    const invalidLocale = await host.actions.get('manage')(caller(2, 'en'), {
      channel: 123,
      operation: 'delete',
      locale: { userId: 9 },
    });
    expect(invalidLocale.error).toContain('not found');
    Object.assign(host.settings, { language: 'en' }); // Ignore legacy server override.
    const clientRussian = await host.actions.get('manage')(caller(2, 'ru'), {
      channel: 123,
      operation: 'delete',
      locale: 'ru',
    });
    expect(clientRussian.error).toContain('канал');
    expect((await host.actions.get('list')(caller())).data).not.toHaveProperty('language');
    await onUnload();
    expect(clock.tasks.size).toBe(0);
  });
  test('name sanitation, length and number reservation; settings clamped and read live', async () => {
    expect(clean(' a\n \u0000 b ')).toBe('a b');
    expect(template('{user} / {lobby} {number}', 'x'.repeat(100), 'Lobby', 12, 27)).toHaveLength(
      27,
    );
    expect(template('{user} / {lobby} {number}', 'x'.repeat(100), 'Lobby', 12, 27)).toEndWith('12');
    expect(template('{user} {number}', '{number}', 'Lobby', 7, 27)).toBe('{number} 7');
    expect(template('{number}'.repeat(100), 'User', 'Lobby', 12, 27)).toBe('Voice 12');
    const read = await registerSettings(host.ctx);
    host.settings.delay = -1;
    expect(read().delay).toBe(0);
    host.settings.maxDelay = Infinity;
    expect(read().maxDelay).toBe(0);
    host.settings.name = '{unknown}';
    expect(read().name).toBe('{user} · {number}');
    host.settings.name = '';
    expect(read().name).toBe('{user} · {number}');
  });
});
