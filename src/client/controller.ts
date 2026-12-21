import type { ChannelView, EntryResult, Push, Reply } from '../shared';
import { language, message, type Key } from '../i18n';
import { mountTheme } from './theme';
import { clientLocale } from './locale';

export type Bridge = {
  state(): {
    currentVoiceChannelId?: number;
    ownUserId?: number;
    channels: { id: number; name: string }[];
  };
  list(): Promise<Reply<{ channels: ChannelView[]; lobbies: number[] }>>;
  enter(channel: number, password: string): Promise<Reply<EntryResult>>;
  select(id: number): void;
  push(handler: (data: Push) => void): () => void;
};
const rowSelector = '[data-testid="channel-item"]';
export class Controller {
  channels: ChannelView[] = [];
  lobbies = new Set<number>();
  private create?: (id: number) => void;
  private stopped = false;
  private running = false;
  private releaseTheme?: () => void;
  private refreshing?: Promise<void>;
  private timer?: ReturnType<typeof setInterval>;
  private unsubscribe?: () => void;
  private dialog?: HTMLElement;
  private bypass?: number;
  private promptTimes = new Map<number, number>();
  private listeners = new Set<() => void>();
  private updateDialogLanguage?: () => void;
  private lastLanguage?: string;
  private storageChanged = (event: StorageEvent) => {
    if (event.key === 'sharkord-language' || event.key === null) this.syncLanguage();
  };
  constructor(
    readonly document: Document,
    readonly bridge: Bridge,
    readonly locale: () => string = () => clientLocale(document),
  ) {}
  get currentLanguage() {
    return language(this.locale());
  }
  t(key: Key, values?: Record<string, unknown>) {
    return message(key, this.currentLanguage, values);
  }
  private emit() {
    this.updateDialogLanguage?.();
    this.listeners.forEach((fn) => fn());
  }
  syncLanguage = () => {
    const current = this.currentLanguage;
    if (current !== this.lastLanguage) {
      this.lastLanguage = current;
      this.emit();
    }
  };
  private changed = () => {
    queueMicrotask(() => {
      if (!this.stopped) this.syncLanguage();
    });
  };
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  async refresh() {
    this.syncLanguage();
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      try {
        const reply = await this.bridge.list();
        if (!this.stopped && reply.ok) {
          this.channels = reply.data.channels;
          this.lobbies = new Set(reply.data.lobbies);
          this.emit();
        }
      } catch {
        /* Poll again; never turn a network failure into authorization. */
      }
    })().finally(() => {
      this.refreshing = undefined;
    });
    return this.refreshing;
  }
  start(create?: (id: number) => void) {
    if (this.running) return;
    this.create = create;
    this.running = true;
    this.releaseTheme = mountTheme(this.document);
    this.stopped = false;
    this.document.addEventListener('click', this.click, true);
    this.document.addEventListener('change', this.changed, true);
    this.document.defaultView?.addEventListener('storage', this.storageChanged);
    this.document.defaultView?.addEventListener('focus', this.syncLanguage);
    this.unsubscribe = this.bridge.push((data) => {
      if (data.type === 'changed') void this.refresh();
      else if (data.type === 'password') this.prompt(data.channelId);
    });
    void this.refresh();
    this.timer = setInterval(() => {
      void this.refresh();
    }, 5000);
  }
  stop() {
    this.create = undefined;
    this.lobbies.clear();
    this.running = false;
    this.releaseTheme?.();
    this.releaseTheme = undefined;
    this.stopped = true;
    this.document.removeEventListener('click', this.click, true);
    this.document.removeEventListener('change', this.changed, true);
    this.document.defaultView?.removeEventListener('storage', this.storageChanged);
    this.document.defaultView?.removeEventListener('focus', this.syncLanguage);
    this.unsubscribe?.();
    if (this.timer !== undefined) clearInterval(this.timer);
    this.dialog?.remove();
    this.dialog = undefined;
    this.updateDialogLanguage = undefined;
    // Sidebar markers may outlive the topbar. Each unsubscribes on unmount.
    this.emit();
  }
  private identify(row: Element): number | undefined {
    const markers = row.querySelectorAll<HTMLElement>('[data-temporary-channel]');
    if (markers.length === 1) {
      const id = Number(markers[0]!.dataset.temporaryChannel);
      if (this.bridge.state().channels.some((c) => c.id === id)) return id;
    }
    // Verified release structure: ChannelName renders span.truncate. Never
    // identify a row by broad textContent (it also contains counts and plugins).
    const name = row.querySelector('span.truncate')?.textContent;
    const matches = this.bridge.state().channels.filter((c) => c.name === name);
    return matches.length === 1 ? matches[0]!.id : undefined;
  }
  private click = (event: MouseEvent) => {
    this.syncLanguage();
    this.changed();
    const target = event.target as Element | null;
    if (!target?.closest || this.dialog?.contains(target)) return;
    const row = target.closest(rowSelector);
    if (!row) return;
    const id = this.identify(row);
    if (id === undefined) return;
    if (this.bypass === id) {
      this.bypass = undefined;
      return;
    }
    if (this.create && this.lobbies.has(id)) {
      const control = target.closest('button,a,input,[role="button"]');
      if (control && row.contains(control) && control !== row) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      this.create(id);
      return;
    }
    const channel = this.channels.find((c) => c.id === id);
    if (
      !channel?.hasPassword ||
      channel.canManage ||
      this.bridge.state().currentVoiceChannelId === id
    )
      return;
    // Capture on document precedes React's root bubble handler. No selection,
    // leaveVoice or joinVoice can run before the password has been accepted.
    event.preventDefault();
    event.stopImmediatePropagation();
    this.prompt(id);
  };
  prompt(id: number) {
    if (this.stopped || this.dialog) return;
    if ((this.promptTimes.get(id) ?? 0) > Date.now()) return;
    this.promptTimes.set(id, Date.now() + 1500);
    const d = this.document;
    const panel = d.createElement('section');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', this.t('password'));
    panel.dataset.temporaryPassword = String(id);
    panel.className = 'tc-overlay';
    const form = d.createElement('form');
    form.className = 'tc-dialog';
    const heading = d.createElement('h2');
    heading.textContent = this.channels.find((c) => c.id === id)?.name ?? this.t('password');
    const label = d.createElement('label');
    label.className = 'tc-label';
    const labelText = d.createElement('span');
    labelText.textContent = this.t('password');
    label.append(labelText);
    const input = d.createElement('input');
    input.type = 'password';
    input.autocomplete = 'current-password';
    input.required = true;
    input.maxLength = 256;
    input.setAttribute('aria-label', this.t('password'));
    input.className = 'tc-input';
    label.append(input);
    const error = d.createElement('p');
    error.setAttribute('role', 'alert');
    error.className = 'tc-status tc-error';
    const submit = d.createElement('button');
    submit.type = 'submit';
    submit.textContent = this.t('confirm');
    const cancel = d.createElement('button');
    cancel.type = 'button';
    cancel.textContent = this.t('cancel');
    submit.className = 'tc-button';
    cancel.className = 'tc-button tc-button-outline';
    const footer = d.createElement('div');
    footer.className = 'tc-dialog-footer';
    footer.append(cancel, submit);
    const previousFocus = d.activeElement as HTMLElement | null;
    const close = () => {
      panel.remove();
      if (this.dialog === panel) this.dialog = undefined;
      this.updateDialogLanguage = undefined;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
    cancel.onclick = close;
    panel.onkeydown = (e) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Tab') {
        const controls = [input, cancel, submit].filter((c) => !c.disabled);
        const first = controls[0]!,
          last = controls.at(-1)!;
        if (e.shiftKey && d.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && d.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      input.disabled = true;
      error.textContent = '';
      try {
        const reply = await this.bridge.enter(id, input.value);
        input.value = '';
        if (this.stopped || this.dialog !== panel) return;
        if (!reply.ok) {
          error.textContent = reply.error;
          return;
        }
        // The successful prompt must disappear even if the host row is absent.
        close();
        if (reply.data.join) this.join(reply.data.channelId);
      } catch {
        if (!this.stopped) error.textContent = this.t('error');
      } finally {
        submit.disabled = false;
        input.disabled = false;
        if (this.dialog === panel) input.focus();
      }
    };
    form.append(heading, label, error, footer);
    panel.append(form);
    d.body.append(panel);
    this.dialog = panel;
    input.focus();
    this.updateDialogLanguage = () => {
      panel.setAttribute('aria-label', this.t('password'));
      heading.textContent = this.channels.find((c) => c.id === id)?.name ?? this.t('password');
      labelText.textContent = this.t('password');
      input.setAttribute('aria-label', this.t('password'));
      submit.textContent = this.t('confirm');
      cancel.textContent = this.t('cancel');
    };
  }
  join(id: number): boolean {
    const rows = [...this.document.querySelectorAll<HTMLElement>(rowSelector)].filter(
      (row) => this.identify(row) === id,
    );
    // A real click re-enters the host's onClick -> useSelectChannel -> joinVoice
    // -> init chain. selectChannel only changes selection and is NOT a join API.
    if (rows.length === 1) {
      this.bypass = id;
      try {
        rows[0]!.click();
      } finally {
        this.bypass = undefined;
      }
      return true;
    }
    this.bridge.select(id);
    return false;
  }
}
