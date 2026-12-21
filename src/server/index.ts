import type { PluginContext, TInvokerContext } from '@sharkord/plugin-sdk';
import { isLanguage } from '../i18n';
import type { Contract } from '../shared';
import { Service } from './service';
import { registerSettings } from './settings';

let service: Service | undefined;
// Client language is only a display preference, never authorization context.
function localizedCaller(caller: TInvokerContext, locale: unknown): TInvokerContext {
  return isLanguage(locale) ? { ...caller, locale } : caller;
}
export async function onLoad(ctx: PluginContext<Contract>) {
  const settings = await registerSettings(ctx);
  const instance = new Service(ctx, settings);
  service = instance;
  try {
    await instance.start();
    ctx.actions.register({
      name: 'list',
      executes: (caller) =>
        instance.answer(caller, () =>
          instance.enqueue(async () => ({
            channels: await instance.list(caller.userId),
            lobbies: await instance.visibleLobbies(caller.userId),
          })),
        ),
    });
    ctx.actions.register({
      name: 'create',
      executes: (caller, payload) =>
        instance.answer(localizedCaller(caller, payload?.locale), () =>
          instance.enqueue(() => instance.createFromClick(caller.userId, payload?.lobby)),
        ),
    });
    ctx.actions.register({
      name: 'manage',
      executes: (caller, payload) => {
        const localized = localizedCaller(caller, payload?.locale);
        return instance.answer(localized, () =>
          instance.enqueue(() => instance.manage(localized, payload)),
        );
      },
    });
    ctx.actions.register({
      name: 'enter',
      executes: (caller, payload) => {
        const localized = localizedCaller(caller, payload?.locale);
        return instance.answer(localized, () =>
          instance.enqueue(() => instance.enter(localized, payload?.channel, payload?.password)),
        );
      },
    });
    ctx.hooks.onBeforeVoiceJoin(({ userId, channelId, movedByModerator }) =>
      instance.gate(userId, channelId, movedByModerator),
    );
    ctx.hooks.onBeforeChannelDelete(({ userId, channelId }) => instance.protect(userId, channelId));
    ctx.events.on('user:joined_voice', ({ userId, channelId }) => {
      instance.notifyJoin(userId, channelId);
    });
    ctx.events.on('user:left_voice', ({ userId, channelId }) => {
      instance.notifyLeave(userId, channelId);
    });
    ctx.events.on('channel:updated', ({ channelId }) => {
      instance.background(() => instance.updated(channelId));
    });
    ctx.events.on('channel:deleted', ({ channelId }) => {
      instance.background(() => instance.removed(channelId));
    });
    ctx.events.on('voice:runtime_initialized', ({ channelId }) => {
      instance.background(() => instance.runtimeReady(channelId));
    });
    // Settings are read on every use. The settings manager updates its cache
    // before emitting setting:set, including changes made by the admin interface.
    ctx.events.on('setting:set', () => {
      ctx.push.toAll({ type: 'changed' });
    });
    ctx.ui.enable();
  } catch (e) {
    await instance.stop();
    if (service === instance) service = undefined;
    throw e;
  }
}
export async function onUnload() {
  await service?.stop();
  service = undefined;
}
