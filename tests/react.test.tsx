import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import * as React from 'react';
import type { ChannelView } from '../src/shared';

test('real React root: release-shaped sidebar click is intercepted, GUI controls call server, and unload removes prompt', async () => {
  const browser = new Window({ url: 'http://localhost:4991' });
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const globals: Record<string, unknown> = {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    Element: browser.Element,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [key, value] of Object.entries(globals)) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const { createRoot } = await import('react-dom/client');
  const document = browser.document as unknown as Document;
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let channels: ChannelView[] = [
    {
      id: 10,
      name: 'Room',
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
      age: 1,
      secondsEmpty: -1,
      effectiveDelay: 10,
    },
  ];
  const calls: any[] = [];
  let deleteResult: () => Promise<any> = async () => ({
    ok: false,
    error: 'Deletion refused by server.',
  });
  (browser as any).confirm = () => {
    throw new Error('Native confirmation must never be used');
  };
  let joins = 0;
  let current = 5;
  const direct: number[] = [];
  const selected: number[] = [];
  const errors: string[] = [];
  let published = false;
  let publish = () => {};
  let receive: (data: any) => void = () => {};
  (browser as any).__SHARKORD_REACT__ = React;
  (browser as any).__SHARKORD_STORE__ = {
    getState: () => ({
      channels: [
        { id: 10, name: 'Room' },
        { id: 1, name: 'Lobby' },
        ...(published ? [{ id: 12, name: 'Mine' }] : []),
      ],
      channelPermissions: published ? { 12: ['JOIN'] } : {},
      currentVoiceChannelId: current,
      ownUserId: 2,
    }),
    subscribe: (fn: () => void) => {
      publish = fn;
      return () => {
        publish = () => {};
      };
    },
    hooks: {
      useVoiceControls: () => ({
        join: async (id: number) => {
          direct.push(id);
          current = id;
          return true;
        },
      }),
      useToast: () => ({ error: (message: string) => errors.push(message) }),
    },
    actions: {
      executePluginAction: async (_plugin: string, action: string, payload: any) => {
        calls.push({ action, payload });
        if (action === 'list') return { ok: true, data: { channels, lobbies: [1] } };
        if (action === 'create') return { ok: true, data: { channelId: 12 } };
        if (action === 'enter')
          return payload.password === 'correct'
            ? { ok: true, data: { channelId: 10, join: true } }
            : { ok: false, error: 'Incorrect password.' };
        if (action === 'manage') {
          if (payload.operation === 'delete') return deleteResult();
          if (payload.operation === 'lock') channels = [{ ...channels[0]!, locked: payload.value }];
          return { ok: true, data: 'Channel updated.' };
        }
      },
      onPush: (_id: string, fn: (data: any) => void) => {
        receive = fn;
        return () => {
          receive = () => {};
        };
      },
      selectChannel: (id: number) => selected.push(id),
    },
  };
  try {
    const ui = await import('../src/client/index');
    const Global = ui.components.topbar_right![0]!;
    const Marker = ui.components.channel_list_item![0]!;
    const Page = ui.pages[0]!.component;
    await React.act(async () => {
      root.render(
        <>
          <Global />
          <div
            data-testid="channel-item"
            onClick={() => {
              joins++;
              current = 10;
            }}
          >
            <span className="truncate">Room</span>
            <Marker channelId={10} />
          </div>
          <div
            data-testid="channel-item"
            id="lobby"
            onClick={() => {
              joins++;
              current = 1;
            }}
          >
            <svg className="lucide-volume-2" />
            <div>
              <span className="truncate">Lobby</span>
              <Marker channelId={1} />
            </div>
          </div>
          <Page params={{}} />
        </>,
      );
    });
    const row = document.querySelector<HTMLElement>('[data-testid=channel-item]')!;
    const lobby = document.querySelector<HTMLElement>('#lobby')!;
    expect(lobby.querySelector('[data-tc-lobby]')).not.toBeNull();
    expect(row.querySelector('[data-tc-lobby]')).toBeNull();
    await React.act(async () => {
      lobby.click();
      lobby.click();
    });
    expect(calls.filter((c) => c.action === 'create').map((c) => c.payload.lobby)).toEqual([1]);
    expect(current).toBe(5);
    expect(direct).toEqual([]);
    await React.act(async () => {
      published = true;
      publish();
    });
    expect(direct).toEqual([12]);
    expect(selected).toEqual([12]);
    expect(errors).toEqual([]);
    current = 5;
    await React.act(async () => {
      row.click();
    });
    expect(joins).toBe(0);
    expect(current).toBe(5);
    expect(document.querySelector('[role=dialog]')).not.toBeNull();
    const submit = async (password: string) => {
      await React.act(async () => {
        document.querySelector<HTMLInputElement>('input[type=password]')!.value = password;
        const form = document.querySelector('[role=dialog] form')!;
        form.dispatchEvent(
          new browser.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event,
        );
      });
    };
    await submit('wrong');
    expect(joins).toBe(0);
    expect(document.querySelector('[role=alert]')!.textContent).toBe('Incorrect password.');
    await submit('correct');
    expect(joins).toBe(1);
    expect(document.querySelector('[role=dialog]')).toBeNull();
    channels = [{ ...channels[0]!, canManage: true, canConfigureDelay: true }];
    await React.act(async () => {
      receive({ type: 'changed' });
    });
    const lock = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === 'Lock',
    )!;
    expect(lock).toBeDefined();
    await React.act(async () => {
      lock.click();
    });
    expect(
      calls.some(
        (c) => c.action === 'manage' && c.payload.operation === 'lock' && c.payload.value === true,
      ),
    ).toBe(true);
    expect(document.body.textContent).toContain('Unlock');
    expect(document.querySelector('.tc-card h3')!.textContent).toBe('Room');
    expect(document.querySelector('.tc-channel-id')).toBeNull();
    expect(document.body.textContent).not.toContain('Age (seconds)');
    expect(document.body.textContent).not.toContain('Transfer to user ID');
    expect(
      [...document.querySelectorAll('.tc-field label')].some(
        (label) => label.textContent === 'Delete delay (seconds)',
      ),
    ).toBe(false);
    expect(document.body.textContent).not.toContain('Delete delay (seconds)');
    const adminContainer = document.createElement('div');
    document.body.append(adminContainer);
    const adminRoot = createRoot(adminContainer);
    const AdminPage = ui.tabs[0]!.component;
    await React.act(async () => {
      adminRoot.render(<AdminPage />);
    });
    const delayForm = [...adminContainer.querySelectorAll<HTMLFormElement>('form')].find(
      (form) => form.querySelector('label')?.textContent === 'Delete delay (seconds)',
    )!;
    expect(delayForm).toBeDefined();
    await React.act(async () => {
      delayForm.dispatchEvent(
        new browser.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event,
      );
    });
    expect(
      calls.some(
        (c) => c.action === 'manage' && c.payload.operation === 'delay' && c.payload.value === 10,
      ),
    ).toBe(true);
    await React.act(async () => {
      adminRoot.unmount();
    });
    adminContainer.remove();
    const bannerContainer = document.createElement('div');
    document.body.append(bannerContainer);
    const bannerRoot = createRoot(bannerContainer);
    const Banner = ui.components.channel_banner![0]!;
    await React.act(async () => {
      bannerRoot.render(<Banner channelId={1} />);
    });
    expect(bannerContainer.childElementCount).toBe(0);
    await React.act(async () => {
      bannerRoot.render(<Banner channelId={10} />);
    });
    expect(bannerContainer.textContent).toContain('10 s without participants');
    expect(bannerContainer.querySelector('summary')?.textContent).toBe('Channel controls');
    expect(bannerContainer.textContent).toContain('Unlock');
    expect(bannerContainer.textContent).not.toContain('Delete delay (seconds)');
    expect(document.querySelector('select')).toBeNull();
    const changeClientLanguage = async (locale: string) => {
      await React.act(async () => {
        browser.localStorage.setItem('sharkord-language', locale);
        browser.dispatchEvent(
          new browser.StorageEvent('storage', { key: 'sharkord-language', newValue: locale }),
        );
      });
    };
    await changeClientLanguage('ru');
    expect(bannerContainer.textContent).toContain('Управление каналом');
    await React.act(async () => {
      bannerRoot.unmount();
    });
    bannerContainer.remove();
    expect(document.querySelector('h1')!.textContent).toBe('Временные каналы');
    expect(document.body.textContent).toContain('Мягкий лимит участников');
    expect(document.body.textContent).not.toContain('Возраст (сек.)');
    expect(document.body.textContent).not.toContain('Передать пользователю');
    expect(browser.localStorage.getItem('temporary-channels-language')).toBeNull();
    const russianDelete = [
      ...document.querySelectorAll<HTMLButtonElement>('.tc-actions button'),
    ].find((button) => button.textContent === 'Удалить канал')!;
    await React.act(async () => {
      russianDelete.click();
    });
    expect(document.querySelector('dialog h2')!.textContent).toBe('Удалить канал?');
    expect(document.querySelector('dialog')!.textContent).toContain(
      'Это действие нельзя отменить.',
    );
    await changeClientLanguage('en');
    expect(document.querySelector('dialog h2')!.textContent).toBe('Delete channel?');
    await React.act(async () => {
      document.querySelector<HTMLButtonElement>('dialog button')!.click();
    });
    await changeClientLanguage('ru');
    const unlock = [...document.querySelectorAll<HTMLButtonElement>('.tc-actions button')].find(
      (button) => button.textContent === 'Открыть',
    )!;
    await React.act(async () => {
      unlock.click();
    });
    expect(calls.filter((c) => c.action === 'manage').at(-1)?.payload.locale).toBe('ru');
    await changeClientLanguage('en');
    expect(document.querySelector('h1')!.textContent).toBe('Temporary channels');
    expect(document.querySelector('style[data-temporary-channels-theme]')!.textContent).toContain(
      'var(--primary)',
    );
    expect(document.querySelectorAll('style[data-temporary-channels-theme]')).toHaveLength(1);
    const deleteTrigger = [
      ...document.querySelectorAll<HTMLButtonElement>('.tc-actions button'),
    ].find((button) => button.textContent === 'Delete channel')!;
    const openDelete = async () => {
      await React.act(async () => {
        deleteTrigger.focus();
        deleteTrigger.click();
      });
      return document.querySelector<HTMLDialogElement>('dialog[role=alertdialog]')!;
    };
    const deleteCalls = () =>
      calls.filter((c) => c.action === 'manage' && c.payload.operation === 'delete');
    let confirmation = await openDelete();
    expect(confirmation.open).toBe(true);
    expect(confirmation.textContent).toContain('“Room”');
    expect(confirmation.textContent).toContain('cannot be undone');
    expect(document.activeElement!.textContent).toBe('Cancel');
    expect(deleteCalls()).toHaveLength(0);
    await React.act(async () => {
      confirmation.querySelector<HTMLButtonElement>('button')!.click();
    });
    expect(document.querySelector('dialog')).toBeNull();
    expect(document.activeElement).toBe(deleteTrigger);
    confirmation = await openDelete();
    await React.act(async () => {
      confirmation.dispatchEvent(
        new browser.Event('cancel', { bubbles: false, cancelable: true }) as unknown as Event,
      );
    });
    expect(document.querySelector('dialog')).toBeNull();
    expect(deleteCalls()).toHaveLength(0);
    confirmation = await openDelete();
    await React.act(async () => {
      confirmation.querySelector<HTMLButtonElement>('.tc-button-danger')!.click();
    });
    expect(confirmation.open).toBe(true);
    expect(confirmation.querySelector('[role=alert]')!.textContent).toBe(
      'Deletion refused by server.',
    );
    expect(deleteCalls()).toHaveLength(1);
    let finishDelete!: (result: any) => void;
    deleteResult = () =>
      new Promise((resolve) => {
        finishDelete = resolve;
      });
    await React.act(async () => {
      const confirm = confirmation.querySelector<HTMLButtonElement>('.tc-button-danger')!;
      confirm.click();
      confirm.click();
    });
    expect(deleteCalls()).toHaveLength(2); // One failed attempt, one pending attempt.
    expect([...confirmation.querySelectorAll('button')].every((button) => button.disabled)).toBe(
      true,
    );
    await React.act(async () => {
      confirmation.dispatchEvent(
        new browser.Event('cancel', { cancelable: true }) as unknown as Event,
      );
    });
    expect(confirmation.open).toBe(true);
    await React.act(async () => {
      channels = [];
      finishDelete({ ok: true, data: 'Channel deleted.' });
    });
    expect(document.querySelector('dialog')).toBeNull();
    expect(deleteCalls()).toHaveLength(2);
    expect(document.body.textContent).toContain('No temporary channels to show.');
    await React.act(async () => {
      receive({ type: 'password', channelId: 11 });
    });
    expect(document.querySelector('[role=dialog]')).not.toBeNull();
    await React.act(async () => {
      root.unmount();
    });
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(document.querySelector('style[data-temporary-channels-theme]')).toBeNull();
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    await browser.happyDOM.close();
  }
});
