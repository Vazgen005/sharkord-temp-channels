import type { PluginContext } from '@sharkord/plugin-sdk';
export const definitions = [
  {
    key: 'lobbies',
    name: 'Lobby channels / Каналы-лобби',
    type: 'channel',
    multiple: true,
    defaultValue: [],
  },
  {
    key: 'category',
    name: 'Target category / Категория',
    type: 'string',
    defaultValue: 'Temporary channels',
  },
  {
    key: 'name',
    name: 'Name template / Шаблон имени',
    type: 'string',
    defaultValue: '{user} · {number}',
  },
  { key: 'topic', name: 'Topic template / Шаблон темы', type: 'string', defaultValue: '' },
  {
    key: 'delay',
    name: 'Delete delay (seconds) / Задержка удаления',
    type: 'number',
    defaultValue: 60,
  },
  { key: 'limit', name: 'Default soft limit / Мягкий лимит', type: 'number', defaultValue: 0 },
  {
    key: 'roles',
    name: 'Allowed roles / Разрешённые роли',
    type: 'role',
    multiple: true,
    defaultValue: [],
  },
  {
    key: 'userCap',
    name: 'Channels per user / Каналов на пользователя',
    type: 'number',
    defaultValue: 1,
  },
  { key: 'totalCap', name: 'Server channel cap / Лимит сервера', type: 'number', defaultValue: 50 },
  {
    key: 'cooldown',
    name: 'Creation cooldown (seconds) / Пауза создания',
    type: 'number',
    defaultValue: 10,
  },
  {
    key: 'reuse',
    name: 'Reuse own channel / Повторно использовать свой канал',
    type: 'boolean',
    defaultValue: true,
  },
  {
    key: 'private',
    name: 'Private by default / Приватный по умолчанию',
    type: 'boolean',
    defaultValue: false,
  },
  {
    key: 'startupDelete',
    name: 'Delete empty at startup / Удалять пустые при запуске',
    type: 'boolean',
    defaultValue: true,
  },
  {
    key: 'transfer',
    name: 'Transfer on owner leave / Передавать при выходе владельца',
    type: 'boolean',
    defaultValue: true,
  },
  {
    key: 'maxDelay',
    name: 'Maximum per-channel delay (seconds) / Максимальная задержка канала',
    type: 'number',
    defaultValue: 3600,
  },
  {
    key: 'protect',
    name: 'Protect channels / Защищать каналы',
    type: 'boolean',
    defaultValue: false,
  },
] as const;
export type Settings = {
  lobbies: number[];
  category: string;
  name: string;
  topic: string;
  delay: number;
  limit: number;
  roles: number[];
  userCap: number;
  totalCap: number;
  cooldown: number;
  reuse: boolean;
  private: boolean;
  startupDelete: boolean;
  transfer: boolean;
  maxDelay: number;
  protect: boolean;
};
export const clamp = (v: unknown, max = 86400, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.min(max, Math.max(0, Math.floor(v)))
    : fallback;
export async function registerSettings(ctx: PluginContext<any>): Promise<() => Settings> {
  const raw = await ctx.settings.register(definitions);
  return () => {
    const s = Object.fromEntries(definitions.map((d) => [d.key, raw.get(d.key)])) as Settings;
    for (const key of ['delay', 'limit', 'userCap', 'totalCap', 'cooldown', 'maxDelay'] as const)
      s[key] = clamp(s[key], key === 'limit' ? 10000 : 86400);
    s.category = clean(s.category).slice(0, 27) || 'Temporary channels';
    s.name =
      typeof s.name === 'string' && !/\{(?!user\}|lobby\}|number\})/.test(s.name) && clean(s.name)
        ? s.name
        : '{user} · {number}';
    return s;
  };
}
export const clean = (s: unknown) =>
  typeof s === 'string'
    ? s
        .replace(/[\p{Cc}\p{Cf}]/gu, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
export function template(
  text: string,
  user: string,
  lobby: string,
  number: number,
  max: number,
): string {
  const marker = '\u0000';
  const expanded = clean(text).replace(/\{(user|lobby|number)\}/g, (_, key) =>
    key === 'user' ? clean(user) : key === 'lobby' ? clean(lobby) : marker,
  );
  if (!expanded.includes(marker)) return expanded.slice(0, max);
  // Reserve every numeric suffix before truncating untrusted substitutions.
  const pieces = expanded.split(marker);
  const digits = String(number);
  if ((pieces.length - 1) * digits.length > max) return `Voice ${digits}`.slice(0, max);
  let room = Math.max(0, max - (pieces.length - 1) * digits.length);
  return pieces
    .map((piece) => {
      const p = piece.slice(0, room);
      room -= p.length;
      return p;
    })
    .join(digits)
    .slice(0, max);
}
