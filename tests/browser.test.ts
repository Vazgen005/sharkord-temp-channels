import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { Controller, type Bridge } from '../src/client/controller';
import type { ChannelView, Push, Reply, EntryResult } from '../src/shared';

let window: Window;
let document: Document;
let controller: Controller;
let joins: number[];
let selected: number[];
let push: (data: Push) => void;
let current: number | undefined;
let entry: Reply<EntryResult>;
let views: ChannelView[];
let bridge: Bridge;
const channel: ChannelView = {
  id: 10,
  name: 'Protected',
  owner: 1,
  category: 2,
  number: 1,
  createdAt: 0,
  emptySince: null,
  limit: 0,
  hasPassword: true,
  locked: false,
  canManage: false,
  canConfigureDelay: false,
  participants: [1],
  secondsEmpty: -1,
  age: 10,
  effectiveDelay: 10,
};
function row(id = 10, name = 'Protected', marker = true) {
  const element = document.createElement('div');
  element.dataset.testid = 'channel-item';
  const label = document.createElement('span');
  label.className = 'truncate';
  label.textContent = name;
  element.append(label);
  if (marker) {
    const mark = document.createElement('span');
    mark.dataset.temporaryChannel = String(id);
    element.append(mark);
  }
  // Executes the host's verified row onClick chain. A join first clears the
  // previous connection, just as released joinVoice does.
  element.addEventListener('click', () => {
    current = undefined;
    joins.push(id);
    current = id;
  });
  document.body.append(element);
  return element;
}
async function submit(password: string) {
  const input = document.querySelector<HTMLInputElement>('input[type=password]')!;
  input.value = password;
  document
    .querySelector('form')!
    .dispatchEvent(
      new window.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event,
    );
  for (let i = 0; i < 10; i++) await Promise.resolve();
}
beforeEach(async () => {
  window = new Window({ url: 'http://localhost:4991' });
  document = window.document as unknown as Document;
  joins = [];
  selected = [];
  current = 5;
  views = [{ ...channel }];
  entry = { ok: true, data: { channelId: 10, join: true } };
  bridge = {
    state: () => ({
      currentVoiceChannelId: current,
      ownUserId: 2,
      channels: views.map((v) => ({ id: v.id, name: v.name })),
    }),
    list: async () => ({ ok: true, data: { channels: views, lobbies: [] } }),
    enter: async (_id, password) =>
      password === 'correct' ? entry : { ok: false, error: 'Incorrect password.' },
    select: (id) => selected.push(id),
    push: (fn) => {
      push = fn;
      return () => {
        push = () => {};
      };
    },
  };
  controller = new Controller(document, bridge);
  controller.start();
  await controller.refresh();
});
afterEach(async () => {
  controller.stop();
  await window.happyDOM.close();
});

test('four steps: capture protected click, preserve current call, type/confirm, exactly one automatic host join and prompt gone', async () => {
  const element = row();
  element.querySelector('span')!.click();
  expect(current).toBe(5);
  expect(joins).toEqual([]);
  expect(document.querySelector('[role=dialog]')).not.toBeNull();
  await submit('correct');
  expect(joins).toEqual([10]);
  expect(current).toBe(10);
  expect(document.querySelector('[role=dialog]')).toBeNull();
  expect(selected).toEqual([]); // Selection is not misrepresented as joining.
});
test('four-step flow also works when not connected to voice', async () => {
  current = undefined;
  row().click();
  expect(joins).toEqual([]);
  await submit('correct');
  expect(joins).toEqual([10]);
  expect(current as number | undefined).toBe(10);
  expect(document.querySelector('[role=dialog]')).toBeNull();
});
test('wrong password keeps dialog open, joins nothing, and displays the server refusal', async () => {
  row().click();
  await submit('wrong');
  expect(document.querySelector('[role=dialog]')).not.toBeNull();
  expect(document.querySelector('[role=alert]')!.textContent).toBe('Incorrect password.');
  expect(current).toBe(5);
  expect(joins).toEqual([]);
  await submit('correct');
  expect(joins).toEqual([10]);
});
test('server moved connected user: successful prompt closes with no extra host join', async () => {
  entry = { ok: true, data: { channelId: 10, join: false } };
  row().click();
  await submit('correct');
  expect(joins).toEqual([]);
  expect(document.querySelector('[role=dialog]')).toBeNull();
});
test('fallback push recovers after refused join cleared voice, auto join and no second click', async () => {
  current = undefined;
  row();
  push({ type: 'password', channelId: 10 });
  await submit('correct');
  expect(joins).toEqual([10]);
  expect(document.querySelector('[role=dialog]')).toBeNull();
});
test('owner/manager and existing participant do not see a needless password prompt', async () => {
  views = [{ ...channel, canManage: true }];
  await controller.refresh();
  row().click();
  expect(joins).toEqual([10]);
  expect(document.querySelector('[role=dialog]')).toBeNull();
  views = [{ ...channel }];
  await controller.refresh();
  joins = [];
  current = 10;
  document.querySelector<HTMLElement>('[data-testid=channel-item]')!.click();
  expect(document.querySelector('[role=dialog]')).toBeNull();
});
test('duplicate names without an identity marker are not guessed; fallback still opens prompt', async () => {
  views = [{ ...channel }, { ...channel, id: 11 }];
  await controller.refresh();
  row(10, 'Protected', false).click();
  expect(joins).toEqual([10]);
  expect(document.querySelector('[role=dialog]')).toBeNull();
  push({ type: 'password', channelId: 10 });
  expect(document.querySelector('[role=dialog]')).not.toBeNull();
});
test('release channel-list slot identity safely distinguishes duplicate names', async () => {
  views = [{ ...channel }, { ...channel, id: 11 }];
  await controller.refresh();
  row(10).click();
  row(11);
  expect(joins).toEqual([]);
  await submit('correct');
  expect(joins).toEqual([10]);
});
test('no host row: prompt still closes, selection fallback never claims to join', async () => {
  push({ type: 'password', channelId: 10 });
  await submit('correct');
  expect(document.querySelector('[role=dialog]')).toBeNull();
  expect(selected).toEqual([10]);
  expect(joins).toEqual([]);
});
test('changed push refreshes password/ownership knowledge instead of keeping stale interception', async () => {
  row();
  views = [{ ...channel, hasPassword: false }];
  push({ type: 'changed' });
  await controller.refresh();
  document.querySelector<HTMLElement>('[data-testid=channel-item]')!.click();
  expect(joins).toEqual([10]);
  expect(document.querySelector('[role=dialog]')).toBeNull();
});
test('periodic refresh repairs a missed push and the polling timer is cleared on unload', async () => {
  controller.stop();
  let poll!: () => void;
  const interval = spyOn(globalThis, 'setInterval').mockImplementation(((
    fn: () => void,
    delay: number,
  ) => {
    expect(delay).toBe(5000);
    poll = fn;
    return 123456;
  }) as typeof setInterval);
  const clear = spyOn(globalThis, 'clearInterval').mockImplementation(() => {});
  try {
    controller.start();
    await controller.refresh();
    row();
    views = [{ ...channel, hasPassword: false }];
    poll();
    await controller.refresh();
    document.querySelector<HTMLElement>('[data-testid=channel-item]')!.click();
    expect(joins).toEqual([10]);
    expect(document.querySelector('[role=dialog]')).toBeNull();
    controller.stop();
    expect(clear).toHaveBeenCalledWith(123456);
  } finally {
    interval.mockRestore();
    clear.mockRestore();
  }
});
test('unload removes prompt, capture listener and push subscription; pending success cannot join after unload', async () => {
  let resolve!: (value: Reply<EntryResult>) => void;
  bridge.enter = () =>
    new Promise((r) => {
      resolve = r;
    });
  const element = row();
  element.click();
  const pending = submit('correct');
  controller.stop();
  resolve({ ok: true, data: { channelId: 10, join: true } });
  await pending;
  expect(document.querySelector('[role=dialog]')).toBeNull();
  expect(joins).toEqual([]);
  push({ type: 'password', channelId: 10 });
  expect(document.querySelector('[role=dialog]')).toBeNull();
  element.click();
  expect(joins).toEqual([10]);
});
test('Russian client setting controls prompt, cancel, accessible input and focus', async () => {
  window.localStorage.setItem('sharkord-language', 'ru');
  row().click();
  const input = document.querySelector<HTMLInputElement>('input')!;
  expect(input.getAttribute('aria-label')).toBe('Пароль');
  expect(document.activeElement).toBe(input);
  document.querySelector<HTMLButtonElement>('button[type=button]')!.click();
  expect(document.querySelector('[role=dialog]')).toBeNull();
  expect(joins).toEqual([]);
});
test('client setting updates the open password prompt without losing typed input; no plugin override', async () => {
  window.localStorage.setItem('temporary-channels-language', 'en'); // Legacy plugin preference is ignored.
  window.localStorage.setItem('sharkord-language', 'ru');
  row().click();
  const input = document.querySelector<HTMLInputElement>('input')!;
  input.value = 'partially typed';
  expect(input.getAttribute('aria-label')).toBe('Пароль');
  window.localStorage.setItem('sharkord-language', 'en');
  window.dispatchEvent(
    new window.StorageEvent('storage', { key: 'sharkord-language', newValue: 'en' }),
  );
  expect(input.getAttribute('aria-label')).toBe('Password');
  expect(input.value).toBe('partially typed');
  expect(document.querySelector('button[type=submit]')!.textContent).toBe('Join');
  const restored = new Controller(document, bridge);
  expect(restored.currentLanguage).toBe('en');
  window.localStorage.setItem('sharkord-language', 'ru');
  document.dispatchEvent(new window.Event('change', { bubbles: true }) as unknown as Event);
  await Promise.resolve();
  expect(input.getAttribute('aria-label')).toBe('Пароль');
  expect(input.value).toBe('partially typed');
  expect(restored.currentLanguage).toBe('ru');
});
