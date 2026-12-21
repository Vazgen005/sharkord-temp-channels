# Released-host capability audit

Target: **Sharkord v0.0.35**, SDK **3**.

Release tag: <https://github.com/Sharkord/sharkord/tree/v0.0.35>

Resolved commit: `0ab00eb30cfe7087b6c63fd7f96773974acac931`

The build checks `sdkVersion` against `packages/shared/src/plugins/manifest.ts`.
The public channels page now accepts the SDK 3 page contract through a wrapper;
only the server settings tab passes the admin flag to the shared view.

## Historical SDK 2 capability audit

On 2026-12-14, `https://api.github.com/repos/Sharkord/sharkord/releases/latest`
returned `v0.0.34` (published 2026-12-13). The source was fetched by tag, not
from `development`:

```sh
git -c http.version=HTTP/1.1 clone --depth 1 --branch v0.0.34 \
  https://github.com/Sharkord/sharkord.git sharkord-v0.0.34
```

Tag object: `3c35c4efdde608099fd6be061d0298eb6fb735d7`  
Resolved commit: `861725e8368a5a88f439d767d118985384dc44ec`

All source paths below refer to that tag:
<https://github.com/Sharkord/sharkord/tree/v0.0.34>.

| Capability / constraint                                                                        | Released source                                                                                                   |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| SDK 2, manifest and server/client entry filenames                                              | `packages/shared/src/plugins/manifest.ts:13-18`                                                                   |
| Durable storage and pagination                                                                 | `packages/plugin-sdk/src/index.ts:842-863`; `apps/server/src/plugins/actions/plugin-storage.ts`                   |
| Plugin actions and authenticated caller locale                                                 | `packages/plugin-sdk/src/index.ts:514-527`; `packages/shared/src/plugins/commands.ts:30-58`                       |
| Host permissions, channel permission lookup                                                    | `packages/plugin-sdk/src/index.ts:787-799`; `packages/shared/src/statics/permissions.ts`                          |
| Channel managers are global `MANAGE_CHANNELS` holders, not a per-channel manager concept       | `packages/shared/src/statics/permissions.ts`; host channel routes/helpers                                         |
| Create voice/private/category; topic cannot be passed to create                                | `packages/plugin-sdk/src/index.ts:888-907`                                                                        |
| 27-character create name, 2–27 rename, 128 topic                                               | `apps/server/src/helpers/channels.ts:26-39`                                                                       |
| Create hooks rewrite names; returned channel is authoritative                                  | `apps/server/src/helpers/channels.ts:63-142`                                                                      |
| No rename hook in this release                                                                 | `apps/server/src/helpers/channels.ts:175-237`                                                                     |
| Host create event occurs before plugin tracking                                                | `apps/server/src/helpers/channels.ts:122-142`                                                                     |
| Occupancy has `users: { userId, state }[]`                                                     | `packages/shared/src/voice.ts:33-37`; `apps/server/src/plugins/create-context.ts:214-215`                         |
| Missing voice runtime throws; never treat it as empty                                          | `apps/server/src/helpers/get-plugin-voice-runtime.ts`                                                             |
| Plugin initialization precedes voice runtime initialization                                    | `apps/server/src/index.ts:26-32`                                                                                  |
| Each voice runtime emits `voice:runtime_initialized`                                           | `apps/server/src/runtimes/voice.ts:348-355`; `apps/server/src/runtimes/index.ts`                                  |
| Move requires an existing voice session, issues a host moderator grant and pushes the browser  | `apps/server/src/helpers/voice-moderation.ts:48-94`                                                               |
| Moderator-move indication is host-controlled, not client payload                               | `apps/server/src/routers/voice/join.ts:40-45,82-109`                                                              |
| Before-join gate can allow/refuse, cannot prompt                                               | `packages/shared/src/plugins/hooks.ts:120-134`                                                                    |
| Before-delete gate distinguishes plugin calls by absent `userId`                               | `packages/shared/src/plugins/hooks.ts:192-205`                                                                    |
| Departure events also occur when runtime closes                                                | `apps/server/src/runtimes/voice.ts`                                                                               |
| Welcome message components are supported and props public                                      | `packages/plugin-sdk/src/index.ts:599-677`; `packages/shared/src/plugins/components.ts:106-135`                   |
| Sidebar pages, administration tabs, topbar and channel-list slots                              | `packages/shared/src/plugins/components.ts:7-22,141-195`                                                          |
| UI requires `USE_PLUGINS` and can be hidden per component                                      | `apps/client/src/components/plugin-slot-renderer/index.tsx:31-44`                                                 |
| Host React/store globals; store actions include selection but **not** voice join               | `packages/shared/src/plugins/client-sdk.ts`; `packages/plugin-sdk/src/client.ts`                                  |
| Channel row has `data-testid="channel-item"`, bubble `onClick`; slot provides exact channel ID | `apps/client/src/components/left-sidebar/channels.tsx:56-69,250-268`; `packages/shared/src/test-ids.ts:10`        |
| Unmarked row name resides in `span.truncate`                                                   | `apps/client/src/components/left-sidebar/channels.tsx:56-69`                                                      |
| Actual row handler calls selection + voice join + initialization                               | `apps/client/src/components/left-sidebar/channels.tsx:282-287,383`; `apps/client/src/hooks/use-select-channel.ts` |
| Join leaves current call before asking server; rejection clears local session                  | `apps/client/src/features/server/voice/actions.ts:252-319`                                                        |
| Client's saved language key is `sharkord-language`                                             | `apps/client/src/helpers/storage.ts:32`; `apps/client/src/i18n/index.ts:27-83`                                    |
| Light/dark semantic color tokens, radius, button/input and dialog styling                      | `apps/client/src/index.css:45-150`; `packages/ui/src/components/{button,input,alert-dialog}.tsx`                  |
| Admin settings update cached reads and emit `setting:set` without using plugin setter          | `apps/server/src/plugins/plugin-settings-manager.ts:102-110,206-235`                                              |

## Vendored typecheck

`vendor/packages/plugin-sdk/src/`, `vendor/packages/shared/src/`, and
`vendor/apps/server/src/db/schema.ts` were copied from v0.0.35.
The host schema is needed because released shared table types infer their
shapes from it; this avoids replacing real host types with hand-written stubs.

The **only source adaptation** is removing `export * from './trpc'` from the
shared barrel `vendor/packages/shared/src/index.ts`. That unrelated export
references the host's entire application router, which plugins do not consume.
No SDK APIs, permissions, hooks, UI slots or data types were added or changed.
Unused upstream tests, fixtures and `trpc.ts` are omitted. Shared package
metadata preserves the upstream `sideEffects: false` flag for tree-shaking.
License: `vendor/LICENSE`.

`tsconfig.json` resolves SDK/shared imports exclusively to these release
sources. Neither typechecking nor bundling depends on the development branch
or an SDK-version-only compatibility assumption.

## Official binary smoke test

Official asset:
<https://github.com/Sharkord/sharkord/releases/download/v0.0.35/sharkord-linux-x64>

SHA-256:
`54682085034cf36d697cd879a83c29951cfbd0252ecb5e0ca948b0805c9da1a2`

The checksum was verified against GitHub's release-asset digest and is checked
again by `scripts/smoke-release.ts`. That script boots the actual released binary
with a new isolated data directory, loopback HTTP/WebRTC addresses, and no
access to an existing server database. It enables the copied production build,
checks the host's plugin-loaded log and persisted version, then cold-boots with
one tracked and one untracked empty voice channel. It verifies deletion of the
tracked channel/record and preservation of the untracked channel.

Raw host logs are never printed by the smoke script because first boot logs
an owner token. Test data uses a unique directory under the operating system's
temporary directory and is removed on exit. Set `KEEP_SMOKE_DATA=1` to retain
it for inspection. No production server configuration is modified.
