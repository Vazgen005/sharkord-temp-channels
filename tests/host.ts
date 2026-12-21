import { spyOn } from 'bun:test';
import type { PluginContext, TInvokerContext } from '@sharkord/plugin-sdk';
import type { Contract, Track } from '../src/shared';
import { Service } from '../src/server/service';
import type { Settings } from '../src/server/settings';

export class Clock {
  now = 100000;
  next = 1;
  tasks = new Map<number, { at: number; fn: () => void }>();
  private mocks: { mockRestore(): void }[];
  constructor() {
    this.mocks = [
      spyOn(Date, 'now').mockImplementation(() => this.now),
      spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms = 0) => {
        const id = this.next++;
        this.tasks.set(id, { at: this.now + ms, fn });
        return id;
      }) as typeof setTimeout),
      spyOn(globalThis, 'clearTimeout').mockImplementation(((id: number) => {
        this.tasks.delete(Number(id));
      }) as typeof clearTimeout),
    ];
  }
  async tick(ms: number, settle: () => Promise<unknown>) {
    const end = this.now + ms;
    for (let n = 0; n < 10000; n++) {
      const task = [...this.tasks]
        .filter(([, t]) => t.at <= end)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!task) {
        this.now = end;
        await settle();
        return;
      }
      this.now = task[1].at;
      this.tasks.delete(task[0]);
      task[1].fn();
      await settle();
    }
    throw new Error('Timer loop');
  }
  restore() {
    this.mocks.forEach((m) => m.mockRestore());
  }
}
export const defaults: Settings = {
  lobbies: [1],
  category: 'Temporary channels',
  name: '{user} · {number}',
  topic: '',
  delay: 10,
  limit: 0,
  roles: [],
  userCap: 1,
  totalCap: 50,
  cooldown: 0,
  reuse: true,
  private: false,
  startupDelete: true,
  transfer: true,
  maxDelay: 3600,
  protect: false,
};
export const caller = (userId = 1, locale = 'en'): TInvokerContext => ({
  userId,
  source: 'api',
  locale: locale as TInvokerContext['locale'],
});
export class Host {
  channels = new Map<number, any>([
    [1, { id: 1, name: 'Lobby', type: 'VOICE', categoryId: 1, private: false }],
  ]);
  categories = new Map<number, any>([[1, { id: 1, name: 'Lobbies' }]]);
  users = new Map<number, any>(
    [1, 2, 3, 9].map((id) => [id, { id, name: `User ${id}`, roleIds: [1] }]),
  );
  occupancy = new Map<number, number[]>([[1, []]]);
  storage = new Map<string, unknown>();
  calls: { action: string; args: any[] }[] = [];
  pushes: any[] = [];
  messages: any[] = [];
  managers = new Set([9]);
  pluginAdmins = new Set([9]);
  deniedVoice = new Set<number>();
  viewers = new Set<string>();
  failMove = false;
  deferMoves = false;
  failOccupancy = false;
  failCreate = false;
  failDelete = false;
  rewrite?: string;
  nextId = 10;
  service!: Service;
  settings = { ...defaults };
  eventHandlers = new Map<string, ((p: any) => void)[]>();
  actions = new Map<string, any>();
  hooks: any = {};
  ctx: PluginContext<Contract>;
  constructor() {
    const record = (action: string, ...args: any[]) => this.calls.push({ action, args });
    this.ctx = {
      logger: {
        log: (...args: any[]) => record('log', ...args),
        debug() {},
        error: (...args: any[]) => record('error', ...args),
      },
      channels: {
        getPermissions: async (id: number) => ({
          users: [...this.viewers]
            .filter((key) => key.startsWith(`${id}:`))
            .map((key) => ({
              userId: Number(key.split(':')[1]),
              permissions: ['VIEW_CHANNEL', 'JOIN', 'SPEAK'],
            })),
          roles: [],
        }),
        setPermissions: async (
          id: number,
          { userId }: { userId: number },
          permissions: string[],
        ) => {
          record('permissions', id, userId, permissions);
          this.viewers.add(`${id}:${userId}`);
        },
        clearPermissions: async (id: number, { userId }: { userId: number }) => {
          this.viewers.delete(`${id}:${userId}`);
        },
        list: async () => [...this.channels.values()],
        get: async (id: number) => this.channels.get(id),
        create: async (input: any) => {
          record('create', input);
          if (this.failCreate) throw new Error('create');
          const c = { ...input, id: this.nextId++, name: this.rewrite ?? input.name };
          this.channels.set(c.id, c);
          this.occupancy.set(c.id, []);
          this.emit('channel:created', { channelId: c.id });
          return c;
        },
        update: async (id: number, values: any) => {
          record('update', id, values);
          Object.assign(this.channels.get(id), values);
          this.emit('channel:updated', { channelId: id });
        },
        delete: async (id: number) => {
          record('delete', id);
          if (this.failDelete) throw new Error('delete');
          this.channels.delete(id);
          this.occupancy.delete(id);
          this.emit('channel:deleted', { channelId: id });
        },
      },
      categories: {
        list: async () => [...this.categories.values()],
        create: async (name: string) => {
          record('category', name);
          const c = { id: this.categories.size + 1, name };
          this.categories.set(c.id, c);
          return c;
        },
      },
      users: { get: async (id: number) => this.users.get(id) },
      roles: { get: async (id: number) => (id === 1 ? { id: 1, name: 'Member' } : undefined) },
      voice: {
        getState: (id: number) => {
          if (this.failOccupancy || !this.occupancy.has(id)) throw new Error('runtime');
          return { users: (this.occupancy.get(id) ?? []).map((userId) => ({ userId })) };
        },
        move: async (user: number, id: number) => {
          record('move', user, id);
          if (this.failMove || ![...this.occupancy.values()].some((p) => p.includes(user)))
            throw new Error('move');
          const gate = await this.service.gate(user, id, true);
          if (gate) throw new Error('gated moderator move');
          if (!this.deferMoves) this.join(user, id);
        },
      },
      permissions: {
        userCan: async (user: number, permission: string) =>
          permission === 'MANAGE_CHANNELS'
            ? this.managers.has(user)
            : permission === 'MANAGE_PLUGINS'
              ? this.pluginAdmins.has(user)
              : !this.deniedVoice.has(user),
        userCanInChannel: async (user: number, id: number) =>
          !this.channels.get(id)?.private ||
          this.viewers.has(`${id}:${user}`) ||
          this.managers.has(user),
      },
      storage: {
        get: async (key: string) => structuredClone(this.storage.get(key)),
        set: async (key: string, value: unknown) => {
          record('persist', key);
          this.storage.set(key, structuredClone(value));
        },
        delete: async (key: string) => {
          this.storage.delete(key);
        },
        list: async (opts: any) =>
          [...this.storage]
            .filter(
              ([key]) => key.startsWith(opts?.prefix ?? '') && (!opts?.after || key > opts.after),
            )
            .sort(([a], [b]) => a.localeCompare(b))
            .slice(0, opts?.limit ?? 100)
            .map(([key, value]) => ({ key, value: structuredClone(value) })),
      },
      messages: {
        send: async (...args: any[]) => {
          this.messages.push(args);
          return { messageId: 100 };
        },
      },
      push: {
        toAll: (data: any) => {
          record('push', data);
          this.pushes.push(data);
        },
        toUser: (user: number, data: any) => {
          this.pushes.push({ user, ...data });
        },
      },
      events: {
        on: (name: string, fn: (p: any) => void) => {
          this.eventHandlers.set(name, [...(this.eventHandlers.get(name) ?? []), fn]);
          return () => {};
        },
      },
      actions: {
        register: (action: any) => {
          this.actions.set(action.name, action.executes);
        },
      },
      hooks: {
        onBeforeVoiceJoin: (fn: any) => {
          this.hooks.join = fn;
        },
        onBeforeChannelDelete: (fn: any) => {
          this.hooks.delete = fn;
        },
      },
      settings: {
        register: async (definitions: any[]) => ({
          get: (key: string) =>
            (this.settings as any)[key] ?? definitions.find((d) => d.key === key)?.defaultValue,
        }),
      },
      ui: { enable: () => record('ui') },
    } as unknown as PluginContext<Contract>;
  }
  emit(name: string, payload: any) {
    this.eventHandlers.get(name)?.forEach((fn) => fn(payload));
  }
  wire() {
    this.eventHandlers.clear();
    this.ctx.events.on('user:joined_voice', (p) => {
      this.service.notifyJoin(p.userId, p.channelId);
    });
    this.ctx.events.on('user:left_voice', (p) => {
      this.service.notifyLeave(p.userId, p.channelId);
    });
    this.ctx.events.on('channel:updated', (p) => {
      this.service.background(() => this.service.updated(p.channelId));
    });
    this.ctx.events.on('channel:deleted', (p) => {
      this.service.background(() => this.service.removed(p.channelId));
    });
  }
  async start() {
    this.service = new Service(this.ctx, () => this.settings);
    await this.service.start();
    this.wire();
  }
  async flush() {
    // A move schedules more events behind the task currently being drained.
    for (let i = 0; i < 10; i++) await this.service.enqueue(async () => {});
  }
  join(user: number, id: number) {
    this.leave(user);
    this.occupancy.set(id, [...(this.occupancy.get(id) ?? []), user]);
    this.emit('user:joined_voice', { userId: user, channelId: id });
  }
  leave(user: number) {
    for (const [id, people] of this.occupancy)
      if (people.includes(user)) {
        this.occupancy.set(
          id,
          people.filter((p) => p !== user),
        );
        this.emit('user:left_voice', { userId: user, channelId: id });
      }
  }
  async create(user = 1) {
    this.join(user, 1);
    await this.flush();
    return [...this.service.tracks.values()].find((r) => r.record.owner === user)!.record.id;
  }
  async manage(id: number, operation: any, value?: unknown, user = 1) {
    return this.service.answer(caller(user), () =>
      this.service.enqueue(() =>
        this.service.manage(caller(user), { channel: id, operation, value }),
      ),
    );
  }
  seed(id: number, overrides: Partial<Track> = {}) {
    const record: Track = {
      id,
      owner: 1,
      category: 2,
      name: `Room ${id}`,
      number: id,
      createdAt: Date.now() - 20000,
      emptySince: Date.now() - 5000,
      limit: 0,
      passwordVersion: 0,
      ...overrides,
    };
    this.channels.set(id, { id, name: record.name, type: 'VOICE', private: false, categoryId: 2 });
    this.occupancy.set(id, []);
    this.storage.set(`track:${id}`, record);
  }
}
