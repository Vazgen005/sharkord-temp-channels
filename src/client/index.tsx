import type { TPluginStore, TPluginComponentsMapBySlotId, TPluginTabs } from '@sharkord/plugin-sdk';
import type { TPluginPages } from '../../vendor/packages/shared/src/plugins/components';
import type { ChannelView, Contract, Operation } from '../shared';
import type * as ReactTypes from 'react';
import { Controller } from './controller';
import type { Key } from '../i18n';
import { mountTheme } from './theme';

// The host supplies React; bundling another copy breaks hooks.
declare global {
  interface Window {
    __SHARKORD_REACT__: typeof ReactTypes;
    __SHARKORD_STORE__: TPluginStore;
  }
}
const React = window.__SHARKORD_REACT__;
const store = window.__SHARKORD_STORE__;
const pluginId = 'temporary-channels';
async function call<K extends keyof Contract['actions']>(
  name: K,
  payload?: Contract['actions'][K]['payload'],
): Promise<Contract['actions'][K]['response']> {
  const localized =
    payload && name !== 'list' ? { ...payload, locale: controller.currentLanguage } : payload;
  return store.actions.executePluginAction(pluginId, name, localized);
}
const controller = new Controller(document, {
  state: () => store.getState(),
  list: () => call('list'),
  enter: (channel, password) => call('enter', { channel, password }),
  select: (id) => store.actions.selectChannel(id),
  push: (fn) => store.actions.onPush(pluginId, (data) => fn(data as Contract['push'])),
});
// The channel publication and the action response travel independently.
function waitForRoom(id: number, signal: AbortSignal) {
  return new Promise<boolean>((resolve) => {
    const finish = (ready: boolean) => {
      clearTimeout(timer);
      unsubscribe();
      signal.removeEventListener('abort', cancel);
      resolve(ready);
    };
    const cancel = () => finish(false);
    const check = () => {
      const state = store.getState();
      if (
        state.channels.some((c) => c.id === id) &&
        state.channelPermissions[id]?.some((p) => p === 'JOIN')
      )
        finish(true);
    };
    const timer = setTimeout(cancel, 3500);
    const unsubscribe = store.subscribe(check);
    signal.addEventListener('abort', cancel);
    check();
  });
}
function Global() {
  const voice = store.hooks.useVoiceControls();
  const toast = store.hooks.useToast();
  const controls = React.useRef({ voice, toast });
  controls.current = { voice, toast };
  React.useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;
    let pending = false;
    controller.start(async (lobby) => {
      if (pending) return;
      pending = true;
      const initial = store.getState().currentVoiceChannelId;
      try {
        const reply = await call('create', { lobby });
        if (signal.aborted) return;
        if (!reply.ok) {
          controls.current.toast.error(reply.error);
          return;
        }
        const id = reply.data.channelId;
        const ready = await waitForRoom(id, signal);
        if (signal.aborted || store.getState().currentVoiceChannelId !== initial) return;
        if (!ready || (initial !== id && !(await controls.current.voice.join(id)))) {
          if (!signal.aborted) controls.current.toast.error(controller.t('joinFailed'));
          return;
        }
        if (!signal.aborted) store.actions.selectChannel(id);
      } catch {
        if (!signal.aborted) controls.current.toast.error(controller.t('error'));
      } finally {
        pending = false;
      }
    });
    return () => {
      abort.abort();
      controller.stop();
    };
  }, []);
  return null;
}
function useChannels() {
  const [, rerender] = React.useReducer((n) => n + 1, 0);
  React.useEffect(() => controller.subscribe(rerender), []);
  return controller.channels;
}
function useLanguage() {
  const [, rerender] = React.useReducer((n) => n + 1, 0);
  React.useEffect(() => controller.subscribe(rerender), []);
}
function useTheme() {
  React.useEffect(() => mountTheme(document), []);
}
function Field({
  channel,
  operation,
  label,
  initial,
  numeric = false,
  password = false,
}: {
  channel: ChannelView;
  operation: Operation;
  label: Key;
  initial: string | number;
  numeric?: boolean;
  password?: boolean;
}) {
  useLanguage();
  const [value, setValue] = React.useState(String(initial));
  const [status, setStatus] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const id = React.useId();
  React.useEffect(() => {
    if (!password) setValue(String(initial));
  }, [initial]);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
          const reply = await call('manage', {
            channel: channel.id,
            operation,
            value: numeric ? Number(value) : value,
          });
          setStatus(reply.ok ? reply.data : reply.error);
          setFailed(!reply.ok);
          if (password) setValue('');
          await controller.refresh();
        } catch {
          setStatus(controller.t('error'));
          setFailed(true);
        } finally {
          setBusy(false);
        }
      }}
      className="tc-field"
    >
      <label className="tc-label" htmlFor={id}>
        {controller.t(label)}
      </label>
      <div className="tc-field-controls">
        <input
          id={id}
          className="tc-input"
          type={password ? 'password' : numeric ? 'number' : 'text'}
          value={value}
          min={numeric ? 0 : undefined}
          step={numeric ? 1 : undefined}
          disabled={busy}
          aria-describedby={status ? `${id}-status` : undefined}
          maxLength={password ? 256 : operation === 'rename' ? 27 : undefined}
          onChange={(e) => setValue(e.currentTarget.value)}
        />
        <button className="tc-button tc-button-secondary" disabled={busy}>
          {controller.t('save')}
        </button>
      </div>
      <p
        id={`${id}-status`}
        className={`tc-status${failed ? ' tc-error' : ''}`}
        role={failed ? 'alert' : 'status'}
      >
        {status}
      </p>
    </form>
  );
}
function DeleteConfirmation({ channel, close }: { channel: ChannelView; close: () => void }) {
  useLanguage();
  const dialog = React.useRef<HTMLDialogElement>(null);
  const cancel = React.useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = React.useState(false);
  const submitting = React.useRef(false);
  const [error, setError] = React.useState('');
  const titleId = React.useId();
  const descriptionId = React.useId();
  React.useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const element = dialog.current!;
    element.showModal();
    cancel.current?.focus();
    return () => {
      element.close();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="tc-dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      aria-busy={busy}
      onCancel={(e) => {
        e.preventDefault();
        if (!submitting.current) close();
      }}
    >
      <h2 id={titleId}>{controller.t('deleteTitle')}</h2>
      <p id={descriptionId} className="tc-dialog-description">
        {controller.t('deleteDescription', { name: channel.name })}
      </p>
      {error && (
        <p className="tc-status tc-error" role="alert">
          {error}
        </p>
      )}
      <div className="tc-dialog-footer">
        <button
          ref={cancel}
          type="button"
          className="tc-button tc-button-outline"
          disabled={busy}
          onClick={close}
        >
          {controller.t('cancel')}
        </button>
        <button
          type="button"
          className="tc-button tc-button-danger"
          disabled={busy}
          onClick={async () => {
            if (submitting.current) return;
            submitting.current = true;
            setBusy(true);
            setError('');
            try {
              const reply = await call('manage', { channel: channel.id, operation: 'delete' });
              if (!reply.ok) {
                setError(reply.error);
                return;
              }
              close();
              await controller.refresh();
            } catch {
              setError(controller.t('error'));
            } finally {
              submitting.current = false;
              setBusy(false);
            }
          }}
        >
          {controller.t(busy ? 'deleting' : 'remove')}
        </button>
      </div>
    </dialog>
  );
}
function Card({ channel, admin = false }: { channel: ChannelView; admin?: boolean }) {
  useTheme();
  useLanguage();
  const [status, setStatus] = React.useState('');
  const [failed, setFailed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const mutate = async (operation: Operation, value?: unknown) => {
    if (busy) return;
    setBusy(true);
    try {
      const reply = await call('manage', { channel: channel.id, operation, value });
      setStatus(reply.ok ? reply.data : reply.error);
      setFailed(!reply.ok);
      await controller.refresh();
    } catch {
      setStatus(controller.t('error'));
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const owner =
    store.getState().users?.find((user) => user.id === channel.owner)?.name ?? channel.owner;
  const stats: [Key, string | number][] = [
    ['owner', owner],
    ['participants', `${channel.participants.length} / ${channel.limit || '∞'}`],
    ['empty', channel.secondsEmpty],
  ];
  if (admin) stats.push(['delay', channel.effectiveDelay]);
  return (
    <article className="tc-card">
      <header className="tc-card-header">
        <h3>{channel.name}</h3>
        <div className="tc-badges">
          <span className="tc-badge">{controller.t(channel.locked ? 'locked' : 'public')}</span>
          {channel.hasPassword && <span className="tc-badge">{controller.t('protected')}</span>}
        </div>
      </header>
      <dl className="tc-stats">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{controller.t(label)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {!channel.canManage && channel.hasPassword && (
        <div className="tc-actions">
          <button className="tc-button" onClick={() => controller.prompt(channel.id)}>
            {controller.t('confirm')}
          </button>
        </div>
      )}
      {channel.canManage && (
        <>
          <div className="tc-fields">
            <Field channel={channel} operation="rename" label="name" initial={channel.name} />
            <Field
              channel={channel}
              operation="limit"
              label="limit"
              initial={channel.limit}
              numeric
            />
            {admin && channel.canConfigureDelay && (
              <Field
                channel={channel}
                operation="delay"
                label="delay"
                initial={channel.effectiveDelay}
                numeric
              />
            )}
            <Field channel={channel} operation="password" label="password" initial="" password />
          </div>
          <div className="tc-actions">
            <button
              className="tc-button tc-button-outline"
              disabled={busy}
              onClick={() => void mutate('lock', !channel.locked)}
            >
              {controller.t(channel.locked ? 'unlock' : 'lock')}
            </button>
            <button
              className="tc-button tc-button-danger"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              {controller.t('remove')}
            </button>
            {status && (
              <p
                className={`tc-status${failed ? ' tc-error' : ''}`}
                role={failed ? 'alert' : 'status'}
              >
                {status}
              </p>
            )}
          </div>
          {confirmDelete && (
            <DeleteConfirmation channel={channel} close={() => setConfirmDelete(false)} />
          )}
        </>
      )}
    </article>
  );
}
function Page({ admin = false }: { admin?: boolean }) {
  useTheme();
  const channels = useChannels();
  return (
    <main className="tc-page">
      <div className="tc-page-inner">
        <header className="tc-page-header">
          <div>
            <h1>{controller.t('title')}</h1>
            <p className="tc-muted tc-page-description">{controller.t('description')}</p>
          </div>
          <button className="tc-button tc-button-outline" onClick={() => void controller.refresh()}>
            {controller.t('refresh')}
          </button>
        </header>
        {!channels.length && <p className="tc-empty">{controller.t('noChannels')}</p>}
        {channels.map((channel) => (
          <Card key={channel.id} channel={channel} admin={admin} />
        ))}
      </div>
    </main>
  );
}
function AdminPage() {
  return <Page admin />;
}
function ChannelBanner({ channelId }: { channelId: number }) {
  const channel = useChannels().find((c) => c.id === channelId);
  if (!channel) return null;
  return (
    <aside className="tc-banner" key={channelId}>
      <p>{controller.t('welcome', { seconds: channel.effectiveDelay })}</p>
      <details>
        <summary>{controller.t(channel.canManage ? 'controls' : 'details')}</summary>
        <Card channel={channel} />
      </details>
    </aside>
  );
}
// Host navigation labels are read once when the module loads; page/dialog
// labels subscribe to subsequent changes in Sharkord's client language.
function ChannelMarker({ channelId }: { channelId: number }) {
  const lobby = React.useSyncExternalStore(controller.subscribe, () =>
    controller.lobbies.has(channelId),
  );
  return (
    <span
      data-temporary-channel={channelId}
      data-tc-lobby={lobby || undefined}
      aria-hidden="true"
    />
  );
}
export const components: TPluginComponentsMapBySlotId = {
  topbar_right: [Global],
  channel_list_item: [ChannelMarker],
  channel_banner: [ChannelBanner],
};
export const pages: TPluginPages = [
  { id: 'channels', label: controller.t('title'), component: () => <Page /> },
];
export const tabs: TPluginTabs = [
  { id: 'channels', label: controller.t('channels'), component: AdminPage },
];
