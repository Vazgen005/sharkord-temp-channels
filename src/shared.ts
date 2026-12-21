export type Track = {
  id: number;
  owner: number;
  category: number;
  number: number;
  name: string;
  createdAt: number;
  emptySince: number | null;
  delay?: number;
  limit: number;
  passwordHash?: string;
  passwordVersion: number;
  ownerAccess?: boolean;
};
export type ChannelView = Omit<Track, 'passwordHash' | 'passwordVersion' | 'ownerAccess'> & {
  hasPassword: boolean;
  locked: boolean;
  canManage: boolean;
  canConfigureDelay: boolean;
  participants: number[];
  secondsEmpty: number;
  age: number;
  effectiveDelay: number;
};
export type Operation = 'rename' | 'limit' | 'delay' | 'lock' | 'password' | 'delete';
export type Request = {
  channel: string | number;
  operation: Operation;
  value?: unknown;
  locale?: 'en' | 'ru';
};
export type Reply<T> = { ok: true; data: T } | { ok: false; error: string };
export type EntryResult = { channelId: number; join: boolean };
export type Push = { type: 'changed' } | { type: 'password'; channelId: number };
export type Contract = {
  actions: {
    list: { payload: void; response: Reply<{ channels: ChannelView[]; lobbies: number[] }> };
    create: {
      payload: { lobby: number; locale?: 'en' | 'ru' };
      response: Reply<{ channelId: number }>;
    };
    manage: { payload: Request; response: Reply<string> };
    enter: {
      payload: { channel: string | number; password: string; locale?: 'en' | 'ru' };
      response: Reply<EntryResult>;
    };
  };
  push: Push;
};
