import { scrypt, timingSafeEqual } from 'node:crypto';
import {
  ChannelPermission,
  ChannelType,
  Permission,
  type PluginContext,
  type TInvokerContext,
} from '@sharkord/plugin-sdk';
import type { ChannelView, Contract, EntryResult, Request, Track } from '../shared';
import { language, message, type Key } from '../i18n';
import { clean, template, type Settings } from './settings';

type Runtime = {
  record: Track;
  people: Set<number>;
  timer?: ReturnType<typeof setTimeout>;
  deleting: boolean;
};
type Grant = { version: number; expires: number };
const ownerPermissions = [
  ChannelPermission.VIEW_CHANNEL,
  ChannelPermission.JOIN,
  ChannelPermission.SPEAK,
];
class Refusal extends Error {
  constructor(
    public key: Key,
    public values: Record<string, unknown> = {},
  ) {
    super(key);
  }
}
export class Service {
  readonly tracks = new Map<number, Runtime>();
  private grants = new Map<string, Grant>();
  private failures = new Map<string, { count: number; until: number }>();
  private prompts = new Map<string, number>();
  private notices = new Map<number, number>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private tail: Promise<unknown> = Promise.resolve();
  private stopped = false;
  private pendingStartup = new Map<number, boolean>();
  private cleanupQueue: number[] = [];
  private cleanupRunning = false;
  private observedVoice = new Map<number, { id: number }>();
  constructor(
    readonly ctx: PluginContext<Contract>,
    readonly settings: () => Settings,
  ) {}
  private say(key: Key, locale?: string, values?: Record<string, unknown>) {
    return message(key, language(locale), values);
  }
  async answer<T>(caller: TInvokerContext, action: () => Promise<T>) {
    try {
      return { ok: true as const, data: await action() };
    } catch (e) {
      if (!(e instanceof Refusal)) this.log('operation failed', e);
      return {
        ok: false as const,
        error:
          e instanceof Refusal
            ? this.say(e.key, caller.locale, e.values)
            : this.say('error', caller.locale),
      };
    }
  }
  private log(operation: string, _error: unknown) {
    // Never log arbitrary exception text: another extension may echo action payloads.
    this.ctx.logger.error(`Temporary channels: ${operation}`);
  }
  enqueue<T>(job: () => Promise<T>): Promise<T> {
    const task = this.tail.then(async () => {
      if (this.stopped) throw new Refusal('missing');
      return job();
    });
    this.tail = task.catch(() => {});
    return task;
  }
  background(job: () => Promise<unknown>) {
    void this.enqueue(job).catch((e) => {
      if (!this.stopped) this.log('background task failed', e);
    });
  }
  notifyJoin(user: number, id: number) {
    // Observe at notification time, not after queued async work. The released
    // move API returns before the browser actually moves; a duplicate lobby
    // signal during that gap must not acquire a second creation lease.
    try {
      if (!this.hostPeople(id).includes(user)) return;
    } catch (e) {
      this.log(`join occupancy unavailable for ${id}`, e);
      return;
    }
    if (this.observedVoice.get(user)?.id === id) return;
    const visit = { id };
    this.observedVoice.set(user, visit);
    this.background(async () => {
      if (this.observedVoice.get(user) === visit) await this.joined(user, id);
    });
  }
  notifyLeave(user: number, id: number) {
    if (this.observedVoice.get(user)?.id === id) {
      try {
        if (!this.hostPeople(id).includes(user)) this.observedVoice.delete(user);
      } catch {
        this.observedVoice.delete(user);
      }
    }
    this.background(() => this.left(user, id));
  }
  private later(job: () => void, ms: number) {
    if (this.stopped) return undefined;
    const timer = setTimeout(
      () => {
        this.timers.delete(timer);
        if (!this.stopped) job();
      },
      Math.max(0, ms),
    );
    this.timers.add(timer);
    return timer;
  }
  private cancel(runtime: Runtime) {
    if (runtime.timer !== undefined) {
      clearTimeout(runtime.timer);
      this.timers.delete(runtime.timer);
      runtime.timer = undefined;
    }
  }
  private changed() {
    if (this.stopped) return;
    try {
      this.ctx.push.toAll({ type: 'changed' });
    } catch (e) {
      this.log('client refresh notification failed', e);
    }
  }
  private save(runtime: Runtime) {
    return this.ctx.storage.set(`track:${runtime.record.id}`, runtime.record);
  }
  delay(r: Track) {
    return r.delay ?? this.settings().delay;
  }
  private arm(runtime: Runtime, remaining = this.delay(runtime.record) * 1000) {
    this.cancel(runtime);
    if (runtime.deleting || !this.tracks.has(runtime.record.id) || this.stopped) return;
    runtime.timer = this.later(
      () => this.background(() => this.expire(runtime.record.id)),
      remaining,
    );
  }
  private hostPeople(id: number) {
    return this.ctx.voice.getState(id).users.map((u) => u.userId);
  }
  private async expire(id: number) {
    const r = this.tracks.get(id);
    if (!r || r.deleting) return;
    this.cancel(r);
    let people: number[];
    try {
      people = this.hostPeople(id);
    } catch (e) {
      if (!(await this.ctx.channels.get(id))) return this.forget(id);
      this.log(`occupancy unavailable for ${id}; deletion deferred`, e);
      this.arm(r, 1000);
      return;
    }
    if (r.people.size || people.length) {
      for (const person of people) r.people.add(person);
      r.record.emptySince = null;
      await this.save(r);
      this.changed();
      return;
    }
    await this.deleteTracked(id);
  }
  private async forget(id: number) {
    const r = this.tracks.get(id);
    if (r) this.cancel(r);
    this.tracks.delete(id);
    this.pendingStartup.delete(id);
    this.invalidate(id);
    await this.ctx.storage.delete(`track:${id}`);
    this.changed();
  }
  async deleteTracked(id: number) {
    const r = this.tracks.get(id);
    if (!r || r.deleting) return false;
    r.deleting = true;
    this.cancel(r);
    try {
      if (await this.ctx.channels.get(id)) await this.ctx.channels.delete(id);
    } catch (e) {
      // The record is a lease, not authority to delete an arbitrary future channel.
      this.log(`delete ${id} failed; lease relinquished`, e);
      if (await this.ctx.channels.get(id)) throw e;
    } finally {
      await this.forget(id);
    }
    return true;
  }
  async start() {
    // Read the complete durable inventory before accepting triggers.
    let after: string | undefined;
    do {
      const page = await this.ctx.storage.list({ prefix: 'track:', limit: 100, after });
      for (const item of page) {
        const record = item.value as Track;
        if (!this.validRecord(record) || item.key !== `track:${record.id}`) {
          this.ctx.logger.error(
            `Temporary channels: invalid durable record ${item.key}; left untouched`,
          );
          continue;
        }
        const channel = await this.ctx.channels.get(record.id);
        if (!channel || channel.type !== ChannelType.VOICE) {
          await this.ctx.storage.delete(item.key);
          continue;
        }
        record.name = channel.name;
        record.category = channel.categoryId ?? record.category;
        let people: number[];
        try {
          people = this.hostPeople(record.id);
        } catch {
          // v0.0.34 initializes plugins BEFORE voice runtimes on cold boot.
          // Unknown is not empty: wait for runtime_initialized (or retry).
          const r: Runtime = { record, people: new Set(), deleting: false };
          this.tracks.set(record.id, r);
          this.pendingStartup.set(record.id, this.settings().startupDelete);
          r.timer = this.later(() => this.background(() => this.runtimeReady(record.id)), 1000);
          continue;
        }
        const r: Runtime = { record, people: new Set(people), deleting: false };
        this.tracks.set(record.id, r);
        if (people.length) {
          record.emptySince = null;
          await this.save(r);
        } else {
          record.emptySince ??= Date.now();
          await this.save(r);
          if (!this.settings().startupDelete)
            this.arm(r, Math.max(0, this.delay(record) * 1000 - (Date.now() - record.emptySince)));
        }
      }
      after = page.length === 100 ? page.at(-1)!.key : undefined;
    } while (after && !this.stopped);
    // One deletion per turn; startup never waits for the cleanup batch.
    if (this.settings().startupDelete) {
      for (const r of this.tracks.values())
        if (!r.people.size && !this.pendingStartup.has(r.record.id))
          this.queueStartupDelete(r.record.id);
    }
  }
  private queueStartupDelete(id: number) {
    this.cleanupQueue.push(id);
    if (this.cleanupRunning) return;
    this.cleanupRunning = true;
    const next = () => {
      const channel = this.cleanupQueue.shift();
      if (channel === undefined || this.stopped) {
        this.cleanupRunning = false;
        return;
      }
      this.background(async () => {
        try {
          await this.expire(channel);
        } finally {
          this.later(next, 25);
        }
      });
    };
    this.later(next, 0);
  }
  async runtimeReady(id: number) {
    if (!this.pendingStartup.has(id)) return;
    const r = this.tracks.get(id);
    if (!r) return;
    this.cancel(r);
    let people: number[];
    try {
      people = this.hostPeople(id);
    } catch {
      if (!(await this.ctx.channels.get(id))) return this.forget(id);
      r.timer = this.later(() => this.background(() => this.runtimeReady(id)), 1000);
      return;
    }
    const deleteEmpty = this.pendingStartup.get(id);
    this.pendingStartup.delete(id);
    r.people = new Set(people);
    if (people.length) r.record.emptySince = null;
    else {
      r.record.emptySince ??= Date.now();
      if (deleteEmpty) this.queueStartupDelete(id);
      else
        this.arm(r, Math.max(0, this.delay(r.record) * 1000 - (Date.now() - r.record.emptySince)));
    }
    await this.save(r);
    this.changed();
  }
  private validRecord(r: Track) {
    return (
      r &&
      Number.isSafeInteger(r.id) &&
      r.id > 0 &&
      Number.isSafeInteger(r.owner) &&
      Number.isSafeInteger(r.category) &&
      Number.isSafeInteger(r.number) &&
      r.number > 0 &&
      typeof r.name === 'string' &&
      Number.isFinite(r.createdAt) &&
      (r.emptySince === null || Number.isFinite(r.emptySince)) &&
      (r.delay === undefined || (Number.isFinite(r.delay) && r.delay >= 0)) &&
      Number.isFinite(r.limit) &&
      r.limit >= 0 &&
      Number.isSafeInteger(r.passwordVersion) &&
      (r.passwordHash === undefined || /^[a-f0-9]{64}$/.test(r.passwordHash))
    );
  }
  async stop() {
    this.stopped = true;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    for (const r of this.tracks.values()) r.timer = undefined;
    await this.tail; // Finish already-running writes before the next instance loads.
    this.grants.clear();
    this.failures.clear();
    this.prompts.clear();
    this.notices.clear();
  }
  async manager(user: number) {
    return this.ctx.permissions.userCan(user, Permission.MANAGE_CHANNELS);
  }
  private async visible(user: number, r: Runtime) {
    const channel = await this.ctx.channels.get(r.record.id);
    return (
      !!channel &&
      (r.record.owner === user ||
        (await this.manager(user)) ||
        !channel.private ||
        (await this.ctx.permissions.userCanInChannel(
          user,
          channel.id,
          ChannelPermission.VIEW_CHANNEL,
        )))
    );
  }
  async list(user: number): Promise<ChannelView[]> {
    const result: ChannelView[] = [];
    const admin = await this.ctx.permissions.userCan(user, Permission.MANAGE_PLUGINS);
    for (const r of this.tracks.values()) {
      if (r.deleting || !(await this.visible(user, r))) continue;
      const channel = await this.ctx.channels.get(r.record.id);
      if (!channel) continue;
      const { passwordHash, passwordVersion, ownerAccess, ...record } = r.record;
      result.push({
        ...record,
        name: channel.name,
        hasPassword: !!passwordHash,
        locked: channel.private,
        canManage: record.owner === user || (await this.manager(user)),
        participants: [...r.people],
        canConfigureDelay: admin && (record.owner === user || (await this.manager(user))),
        secondsEmpty:
          record.emptySince === null
            ? -1
            : Math.max(0, Math.floor((Date.now() - record.emptySince) / 1000)),
        age: Math.max(0, Math.floor((Date.now() - record.createdAt) / 1000)),
        effectiveDelay: this.delay(r.record),
      });
    }
    return result;
  }
  private async resolve(user: number, identity: unknown) {
    if (typeof identity === 'number' || (typeof identity === 'string' && /^\d+$/.test(identity))) {
      const byId = this.tracks.get(Number(identity));
      if (byId && !byId.deleting && (await this.visible(user, byId))) return byId;
    }
    const found: Runtime[] = [];
    for (const r of this.tracks.values()) {
      const channel = await this.ctx.channels.get(r.record.id);
      if (
        channel &&
        (String(r.record.id) === String(identity) || channel.name === identity) &&
        (await this.visible(user, r))
      )
        found.push(r);
    }
    if (found.length !== 1 || found[0]!.deleting) throw new Refusal('missing');
    return found[0]!;
  }
  async manage(caller: TInvokerContext, request: Request) {
    if (
      !request ||
      !['rename', 'limit', 'delay', 'lock', 'password', 'delete'].includes(request.operation)
    )
      throw new Refusal('invalid');
    const r = await this.resolve(caller.userId, request.channel);
    if (
      request.operation === 'delay' &&
      !(await this.ctx.permissions.userCan(caller.userId, Permission.MANAGE_PLUGINS))
    )
      throw new Refusal('adminOnly');
    if (r.record.owner !== caller.userId && !(await this.manager(caller.userId)))
      throw new Refusal('forbidden');
    const id = r.record.id;
    const value = request.value;
    switch (request.operation) {
      case 'rename': {
        const name = clean(value);
        if (name.length < 2 || name.length > 27) throw new Refusal('invalid');
        try {
          await this.ctx.channels.update(id, { name });
          const actual = await this.ctx.channels.get(id);
          if (!actual) throw new Refusal('missing');
          r.record.name = actual.name;
          await this.save(r);
          if (actual.name !== name) throw new Refusal('rename');
        } catch (e) {
          if (e instanceof Refusal) throw e;
          throw new Refusal('rename');
        }
        break;
      }
      case 'limit':
      case 'delay': {
        if (
          typeof value !== 'number' ||
          !Number.isInteger(value) ||
          value < 0 ||
          value > (request.operation === 'delay' ? this.settings().maxDelay : 10000)
        )
          throw new Refusal('invalid');
        if (request.operation === 'limit') r.record.limit = value;
        else {
          r.record.delay = value;
          if (!r.people.size) {
            r.record.emptySince = Date.now();
            this.arm(r);
          }
        }
        break;
      }
      case 'lock':
        if (typeof value !== 'boolean') throw new Refusal('invalid');
        await this.ctx.channels.update(id, { private: value });
        break;
      case 'password':
        if (typeof value !== 'string' || value.length > 256) throw new Refusal('invalid');
        r.record.passwordHash = value ? await this.hash(id, value) : undefined;
        r.record.passwordVersion++;
        this.invalidate(id);
        break;
      case 'delete':
        await this.deleteTracked(id);
        return this.say('deleted', caller.locale);
    }
    await this.save(r);
    this.changed();
    return this.say('updated', caller.locale);
  }
  private hash(id: number, password: string): Promise<string> {
    // Channel identity is the salt; scrypt prevents cheap offline dictionary
    // checks. Runs asynchronously outside join hooks and event notifications.
    return new Promise((resolve, reject) => {
      scrypt(password, `temporary-channels:${id}`, 32, (error, key) =>
        error ? reject(error) : resolve(key.toString('hex')),
      );
    });
  }
  private invalidate(id: number) {
    for (const key of this.grants.keys()) if (key.startsWith(`${id}:`)) this.grants.delete(key);
    for (const key of this.failures.keys()) if (key.startsWith(`${id}:`)) this.failures.delete(key);
  }
  private async voiceChannel(user: number) {
    for (const channel of await this.ctx.channels.list()) {
      if (channel.type !== ChannelType.VOICE) continue;
      try {
        if (this.hostPeople(channel.id).includes(user)) return channel.id;
      } catch (e) {
        this.log(`voice runtime unavailable for ${channel.id}`, e);
      }
    }
    return undefined;
  }
  async enter(caller: TInvokerContext, identity: unknown, password: unknown): Promise<EntryResult> {
    if (typeof password !== 'string' || password.length > 256) throw new Refusal('invalid');
    const r = await this.resolve(caller.userId, identity);
    const id = r.record.id;
    const channel = await this.ctx.channels.get(id);
    const privileged = r.record.owner === caller.userId || (await this.manager(caller.userId));
    if (!channel || (channel.private && !privileged)) throw new Refusal('private');
    if (!r.record.passwordHash) throw new Refusal('noPassword');
    if (!(await this.ctx.permissions.userCan(caller.userId, Permission.JOIN_VOICE_CHANNELS)))
      throw new Refusal('voice');
    if (
      !privileged &&
      !(await this.ctx.permissions.userCanInChannel(caller.userId, id, ChannelPermission.JOIN))
    )
      throw new Refusal('forbidden');
    const key = `${id}:${caller.userId}`;
    const failed = this.failures.get(key);
    if (failed && failed.until > Date.now())
      throw new Refusal('wait', { seconds: Math.ceil((failed.until - Date.now()) / 1000) });
    if (
      !privileged &&
      !timingSafeEqual(
        Buffer.from(await this.hash(id, password), 'hex'),
        Buffer.from(r.record.passwordHash, 'hex'),
      )
    ) {
      const count = (failed?.count ?? 0) + 1;
      this.failures.set(key, {
        count,
        until: Date.now() + Math.min(60, 2 ** Math.min(count - 1, 6)) * 1000,
      });
      throw new Refusal('wrong');
    }
    this.failures.delete(key);
    const current = await this.voiceChannel(caller.userId);
    if (current === id) return { channelId: id, join: false };
    if (current !== undefined) {
      try {
        await this.ctx.voice.move(caller.userId, id);
        return { channelId: id, join: false };
      } catch (e) {
        if ((await this.voiceChannel(caller.userId)) !== undefined) {
          this.log('password move failed', e);
          throw e;
        }
      }
    }
    this.grants.set(key, { version: r.record.passwordVersion, expires: Date.now() + 30000 });
    return { channelId: id, join: true };
  }
  async gate(user: number, id: number, moved: boolean) {
    const r = this.tracks.get(id);
    if (!r || r.deleting || moved) return;
    if (r.record.limit && !r.people.has(user) && this.hostPeople(id).length >= r.record.limit) {
      const owner = await this.ctx.users.get(r.record.owner);
      return { reject: `Channel is full (owner: ${clean(owner?.name) || r.record.owner}).` };
    }
    if (
      !r.record.passwordHash ||
      r.record.owner === user ||
      (await this.manager(user)) ||
      this.hostPeople(id).includes(user)
    )
      return;
    const key = `${id}:${user}`;
    const grant = this.grants.get(key);
    this.grants.delete(key); // Single-use, including expired and stale grants.
    if (grant && grant.expires > Date.now() && grant.version === r.record.passwordVersion) return;
    if ((this.prompts.get(key) ?? 0) <= Date.now()) {
      this.prompts.set(key, Date.now() + 1500);
      try {
        this.ctx.push.toUser(user, { type: 'password', channelId: id });
      } catch (e) {
        this.log('password fallback push failed', e);
      }
    }
    return {
      reject: 'This channel requires a password. Use the Temporary Channels password prompt.',
    };
  }
  async protect(user: number | undefined, id: number) {
    const r = this.tracks.get(id);
    if (
      !r ||
      user === undefined ||
      !this.settings().protect ||
      r.record.owner === user ||
      (await this.manager(user))
    )
      return;
    return { reject: 'Only the owner or a channel manager may delete this temporary channel.' };
  }
  async joined(user: number, id: number) {
    const r = this.tracks.get(id);
    if (r && !r.deleting) {
      // Ignore late joins that no longer describe the host's current state.
      if (!this.hostPeople(id).includes(user) || r.people.has(user)) return;
      r.people.add(user);
      this.cancel(r);
      r.record.emptySince = null;
      await this.save(r);
      this.changed();
    }
    if (this.settings().lobbies.includes(id)) await this.create(user, id);
  }
  async left(user: number, id: number) {
    const r = this.tracks.get(id);
    if (!r || r.deleting || this.hostPeople(id).includes(user) || !r.people.delete(user)) return;
    if (r.record.owner === user && this.settings().transfer && r.people.size) {
      if (r.record.ownerAccess) {
        const { users } = await this.ctx.channels.getPermissions(id);
        const access = users.find((entry) => entry.userId === user)?.permissions;
        if (
          access?.length === ownerPermissions.length &&
          ownerPermissions.every((p) => access.includes(p))
        )
          await this.ctx.channels.clearPermissions(id, { userId: user });
        delete r.record.ownerAccess;
      }
      r.record.owner = r.people.values().next().value!;
    }
    if (!r.people.size) {
      r.record.emptySince = Date.now();
      this.arm(r);
    }
    await this.save(r);
    this.changed();
  }
  async updated(id: number) {
    const r = this.tracks.get(id);
    if (!r || r.deleting) return;
    const channel = await this.ctx.channels.get(id);
    if (!channel) return this.forget(id);
    r.record.name = channel.name;
    r.record.category = channel.categoryId ?? r.record.category;
    await this.save(r);
    this.changed();
  }
  removed(id: number) {
    return this.tracks.has(id) ? this.forget(id) : Promise.resolve();
  }
  private async refusal(user: number, lobby: number, key: Key) {
    if ((this.notices.get(user) ?? 0) > Date.now()) return;
    this.notices.set(user, Date.now() + 5000);
    await this.ctx.messages.send(lobby, `<p>${this.say(key)}</p>`, { previews: false });
  }
  private async moveFromLobby(user: number, visit: { id: number }, target: Runtime, attempt = 0) {
    const id = target.record.id;
    // voice.move only publishes a request. The client can ignore it while
    // finishing its lobby join. Never retry across a leave/rejoin boundary.
    const current = () =>
      !this.stopped &&
      this.observedVoice.get(user) === visit &&
      this.tracks.get(id) === target &&
      !target.deleting &&
      target.record.owner === user &&
      this.settings().lobbies.includes(visit.id);
    if (!current() || !this.hostPeople(visit.id).includes(user)) return;
    try {
      await this.ctx.voice.move(user, id);
    } catch (e) {
      if (attempt === 3) this.log(`creator move failed for ${id}`, e);
    }
    if (attempt < 3 && current()) {
      this.later(
        () => this.background(() => this.moveFromLobby(user, visit, target, attempt + 1)),
        500 * 2 ** attempt,
      );
    }
  }
  async visibleLobbies(user: number) {
    const ids: number[] = [];
    for (const id of this.settings().lobbies) {
      const channel = await this.ctx.channels.get(id);
      if (
        channel?.type === ChannelType.VOICE &&
        !channel.isDm &&
        (await this.ctx.permissions.userCanInChannel(user, id, ChannelPermission.VIEW_CHANNEL))
      )
        ids.push(id);
    }
    return ids;
  }
  async createFromClick(user: number, lobbyId: number) {
    if (!Number.isSafeInteger(lobbyId) || !this.settings().lobbies.includes(lobbyId))
      throw new Refusal('invalid');
    if (!(await this.ctx.permissions.userCanInChannel(user, lobbyId, ChannelPermission.JOIN)))
      throw new Refusal('forbidden');
    const room = await this.provision(user, lobbyId);
    const channelId = room.record.id;
    // A direct join has no moderator move grant. Only grant the owner access
    // to their own private room, never overwrite a configured user override.
    if (!(await this.ctx.permissions.userCanInChannel(user, channelId, ChannelPermission.JOIN))) {
      const channel = await this.ctx.channels.get(channelId);
      if (
        !channel?.private ||
        (await this.ctx.channels.getPermissions(channelId)).users.some(
          (entry) => entry.userId === user,
        )
      )
        throw new Refusal('forbidden');
      await this.ctx.channels.setPermissions(channelId, { userId: user }, ownerPermissions);
      room.record.ownerAccess = true;
      await this.save(room);
    }
    if (!room.people.size) this.arm(room, Math.max(5000, this.delay(room.record) * 1000));
    return { channelId };
  }
  // Fallback for clients that join through the host without the sidebar plugin.
  async create(user: number, lobbyId: number) {
    const visit = this.observedVoice.get(user);
    if (!this.hostPeople(lobbyId).includes(user)) return;
    try {
      const room = await this.provision(user, lobbyId);
      if (visit?.id === lobbyId) await this.moveFromLobby(user, visit, room);
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      if (e.key !== 'missing') await this.refusal(user, lobbyId, e.key);
    }
  }
  // Both entry paths run on the same mutation queue for caps and numbering.
  private async provision(user: number, lobbyId: number): Promise<Runtime> {
    const s = this.settings();
    const lobby = await this.ctx.channels.get(lobbyId);
    if (!s.lobbies.includes(lobbyId) || !lobby || lobby.type !== ChannelType.VOICE || lobby.isDm)
      throw new Refusal('missing');
    if (!(await this.ctx.permissions.userCan(user, Permission.JOIN_VOICE_CHANNELS)))
      throw new Refusal('voice');
    const person = await this.ctx.users.get(user);
    if (!person) throw new Refusal('missing');
    if (s.roles.length) {
      let allowed = false;
      for (const role of s.roles)
        if (person.roleIds.includes(role) && (await this.ctx.roles.get(role))) {
          allowed = true;
          break;
        }
      if (!allowed) throw new Refusal('role');
    }
    const owned = [...this.tracks.values()].filter((r) => r.record.owner === user && !r.deleting);
    if (s.reuse && owned.length) return owned[0]!;
    if (s.userCap && owned.length >= s.userCap) throw new Refusal('userCap');
    if (s.totalCap && this.tracks.size >= s.totalCap) throw new Refusal('totalCap');
    const last = await this.ctx.storage.get<number>(`cooldown:${user}`);
    if (typeof last === 'number' && Date.now() - last < s.cooldown * 1000)
      throw new Refusal('cooldown');
    let category = (await this.ctx.categories.list()).find((c) => c.name === s.category);
    if (!category) category = await this.ctx.categories.create(s.category);
    const used = new Set(
      [...this.tracks.values()]
        .filter((r) => r.record.category === category!.id)
        .map((r) => r.record.number),
    );
    let number = 1;
    while (used.has(number)) number++;
    const username = person.name;
    const name = template(s.name, username, lobby.name, number, 27) || `Voice ${number}`;
    const channel = await this.ctx.channels.create({
      name,
      type: ChannelType.VOICE,
      categoryId: category.id,
      private: s.private,
    });
    const record: Track = {
      id: channel.id,
      owner: user,
      category: category.id,
      number,
      name: channel.name,
      createdAt: Date.now(),
      emptySince: Date.now(),
      limit: s.limit,
      passwordVersion: 0,
    };
    const r: Runtime = { record, people: new Set(), deleting: false };
    // Acquire the in-memory deletion lease even if durable storage is temporarily
    // unavailable; never move before durable tracking succeeds.
    this.tracks.set(channel.id, r);
    try {
      await this.save(r);
    } catch (e) {
      this.arm(r);
      throw e;
    }
    this.changed();
    // Allow time for the browser to follow the move even with zero delete delay.
    // Once occupied, the normal last-leave timer uses the configured delay.
    this.arm(r, Math.max(5000, this.delay(record) * 1000));
    await this.ctx.storage.set(`cooldown:${user}`, Date.now());
    if (s.topic) {
      try {
        await this.ctx.channels.update(channel.id, {
          topic: template(s.topic, username, lobby.name, number, 128),
        });
      } catch (e) {
        this.log(`topic update failed for ${channel.id}`, e);
      }
    }
    return r;
  }
}
