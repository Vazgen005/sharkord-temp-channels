# Temporary Channels

[Русский](README.ru.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

TeamSpeak-style temporary voice channels for **Sharkord v0.0.35**, SDK 3.
Click a **+** lobby to create your own voice channel. Manage it through Sharkord's
interface; the plugin deletes it automatically after it becomes empty.

- Sidebar page, admin tab and voice chat banner controls.
- Password protection, soft participant limits and automatic ownership transfer.
- English/Russian localization follows the client's language.
- Persistent tracking, permission checks and restart reconciliation.
- **GPL-3.0-only**, with third-party notices preserved.

## Installation

Download the `.tar.gz` package from this repository's GitHub Releases, or build it:

Building requires Bun 1.4.4 or newer and `tar`.

```sh
bun install --frozen-lockfile
bun run verify
```

The build leaves only `dist/temporary-channels-2.1.2.tar.gz`. The archive contains
the manifest, server/client bundles, GPL license and third-party notices.

Extract the archive into your Sharkord data directory under
`plugins/temporary-channels/`. The resulting structure must be:

```text
plugins/temporary-channels/
  manifest.json
  server/index.js
  client/index.js
  LICENSE
  THIRD_PARTY_NOTICES.md
```

Enable plugins in Sharkord's server settings, enable Temporary Channels, and
give the intended roles **Use plugins**. The `list`, `create`, `manage`, and `enter`
actions enforce authorization on the server.
Select voice lobby channels in the plugin's Settings tab.

**Restart the Sharkord server after every rebuild/replacement.** A rebuild is
not a reload. Bump `version` in both `package.json` and `manifest.json` when
publishing a changed bundle; the host uses the version for browser caching.
Back up the server database before replacing an older plugin. No migration
from an unspecified previous plugin's storage format is included.

Do not install into the repository checkout: install into the running server's
data directory (normally `~/.config/sharkord`, or `SHARKORD_DATA_PATH`).
Durable records and creation cooldowns use Sharkord's plugin storage in its
database, never the replaceable plugin folder. Removing the plugin through
Sharkord also removes its plugin storage: delete its temporary channels first.
Manually removing tracking records deliberately relinquishes deletion authority.

## Use

Click a lobby marked **+** in the sidebar. The server checks lobby access,
voice permission, roles, caps and cooldown. Your browser joins the new room
directly, or your existing room if reuse is enabled. A refusal leaves your
current call intact. Keep the topbar and channel list item components enabled.
Clients without the sidebar integration can still join the lobby to trigger
creation and a server move. New rooms get at least five seconds for entry.

The channel has a deletion timer **from creation**, including when the move
fails. Joining cancels it; the last departure starts the full delay again.
Expiry checks both event bookkeeping and current host occupancy. A missing
or unreadable occupancy is never interpreted as empty.

### Graphical interface

- **Sidebar → Temporary channels:** all temporary channels you may see.
- **Plugin administration → Channels tab:** the same permission-filtered
  interface, including seconds empty (`-1` when occupied), participant
  count, owner, delay, limit, password and lock flags. Channel managers see all.
- **Voice chat banner:** expand the banner above chat for status and controls.
  Creating a room posts no welcome message and generates no message notifications.

Owners and channel managers can rename, set a soft participant limit,
lock/unlock, set/clear a password, or delete. Delete delay is shown and edited
only in the plugin's **administration Channels tab**, not on the sidebar page
or chat banner. Editing it requires **Manage plugins** as well as
channel management rights, checked on every server request.
Manual ownership transfer is unavailable; automatic transfer on owner departure
remains controlled by the `transfer` setting.
Saving an **empty password removes it**. Deletion uses an in-page HTML dialog
with cancel/confirm controls and server errors, not a browser confirmation.
Controls and dialogs follow Sharkord's light/dark theme tokens.

English/Russian translations follow the language selected in **Sharkord's
client settings**. There is no separate plugin selector or forced language.
Controls, open dialogs and new server action replies follow client changes
without losing form input. Unsupported client languages fall back to English.
Every operation is checked on the server, including when a modified client
calls an action directly. All interfaces call the same service.

There are **no chat commands** in this version. Neither owners nor ordinary
users need command-line commands or numeric channel IDs to join: click a
channel or use its graphical panel. The server entry action also accepts a
channel's unique exact name or its numeric ID; ambiguous names are refused.

### Passwords

The normal sequence is:

1. Click the protected channel.
2. Its password dialog opens; the current voice call is untouched.
3. Type the password and confirm.
4. You enter; the dialog disappears.

Verification is server-side. Only a channel-identity-salted, one-way **scrypt**
hash is stored. Lists, push events and logs never contain the password or hash.
Failed guesses back off per user/channel (1–60 seconds); repeated prompts are
throttled. Changing/clearing a password invalidates entry grants immediately.

Already-connected users are moved through the server's move API. Disconnected
users receive a single-use **30-second** grant; the browser replays the
verified host sidebar click, which actually connects voice. Selecting a
channel alone is not treated as joining.

Owners, channel managers and people already inside are not prompted.
Moderator/plugin moves bypass password and soft-limit gates. The password
action never makes a private channel accessible to an ordinary user.

If interception is unavailable or stale, the server refuses a bare join and
pushes the same dialog to the plugin UI. Sharkord may show its own English
refusal and may already have disconnected the user; correct entry then grants
and replays the join without asking for the password twice. If the sidebar
row is unavailable/ambiguous, the dialog still closes and the plugin brings
the channel into view; a manual click within the grant's lifetime is the
documented degraded path. Duplicate names are resolved using the release's
channel-list slot ID marker; without a marker, ambiguous names are never guessed.

The interception and dialog require the plugin UI to be enabled and visible
to the role. Hiding its topbar component or removing **Use plugins** disables
the interactive recovery too; the server password gate remains effective.

## Settings

Settings are read live. Numeric values are finite, nonnegative integers,
clamped on read; upper bound is 86,400, except the default soft limit (10,000).
Admin-configured per-channel delays must also be within `maxDelay`.

| Key             | Default              | Meaning                                                         |
| --------------- | -------------------- | --------------------------------------------------------------- |
| `lobbies`       | none                 | Voice channels that create/reuse temporary channels             |
| `category`      | `Temporary channels` | Target category name, created if missing                        |
| `name`          | `{user} · {number}`  | Name template; `{user}`, `{lobby}`, `{number}`                  |
| `topic`         | empty                | Optional topic with the same placeholders                       |
| `delay`         | 60 s                 | Empty deletion delay; zero means immediate                      |
| `limit`         | 0                    | New-channel soft limit; zero means unlimited                    |
| `roles`         | none                 | Creation whitelist; empty allows all with voice permission      |
| `userCap`       | 1                    | Temporary channels per owner; zero means unlimited              |
| `totalCap`      | 50                   | Total tracked channels; zero means unlimited                    |
| `cooldown`      | 10 s                 | Per-user creation cooldown, durable across reconnects/restarts  |
| `reuse`         | on                   | Reuse an owned channel **before** checking caps/cooldown        |
| `private`       | off                  | Create with the host's private flag                             |
| `startupDelete` | on                   | Delete empty tracked channels after startup                     |
| `transfer`      | on                   | Owner departure transfers to the earliest remaining participant |
| `maxDelay`      | 3,600 s              | Maximum admin-configurable per-channel delay                    |
| `protect`       | off                  | When on, reject host deletion by a non-owner/non-manager        |

Empty/invalid name templates fall back to the default. User substitutions
are sanitized. Names fit the released host's 27-character limit, renames
require 2–27 characters, and topics fit 128 characters. Number placeholders
reserve space before truncating text. Numbers are durable, category-local,
lowest-free positive integers, unaffected by renames.

Changed default delays apply only to newly started timers. A channel override
takes precedence; changing it while empty restarts its full timer. No delay
is inherited from a lobby. Categories and lobbies are re-resolved, and selected
roles are checked for continued existence.

Public refusal messages use English because the voice-event API has
no requesting-client language context. Private action replies and GUI labels
follow Sharkord's selected client language. UI actions send the current locale
so replies do not depend on the host's older session-language snapshot.
Unavoidable host/gate notices remain English. Non-English/Russian locales
fall back to English.

## Restarts and safety

Startup removes orphan records and reads real occupancy. Occupied channels
are retained without timers. Empty ones are deleted in a paced background
batch by default, or resume their elapsed empty delay when `startupDelete`
is off. On a cold v0.0.35 boot, plugins load before voice runtimes; reconciliation
waits for `voice:runtime_initialized`, with a safe retry if needed.

Only records created/tracked by this plugin grant deletion authority.
Duplicate signals cannot decrement a count, create twice, rearm a deleted
channel, or delete twice. All mutations share a queue, including category
number allocation and creation caps. Event handlers schedule work and return.
Timers belong to the instance and are cleared on unload.

Failed host deletions are logged and the tracking record is removed. A host/plugin refusing deletion
can therefore leave an untracked channel requiring manual administrator
cleanup; the plugin will not later guess that it owns it.

## Host limitations / TeamSpeak approximations

- **No native passwords:** browser interception + server gate + temporary grants.
  Other host join surfaces or a disabled UI can take the degraded path above.
- **No native participant cap:** the plugin enforces a **soft** limit on voluntary
  joins. Concurrent joins can race; moderator/plugin moves intentionally bypass it.
- **Private rooms:** direct entry can grant the owner view, join and speak
  access. Existing user overrides are preserved. Ownership transfer removes
  the plugin's unchanged grant from the previous owner.
- **No nested subchannels:** one category with a flat list of voice channels.
- **No join-time input hook:** prompts run in the browser, never in the hook.
- **No server-initiated voice connection:** moves require an existing connection;
  disconnected entry must be completed by the browser.
- After restart the host exposes occupancy, not original join timestamps:
  surviving participants' host order is the best available ownership-transfer
  order when hot-enabling the plugin. Cold restarts have no surviving sessions.
- GUI refresh pushes are best-effort; a **5-second poll** repairs stale state.
- Static sidebar/admin tab labels are localized when the client bundle loads;
  reload the client after changing language to update those host-owned labels.
  Settings metadata remains bilingual because the released host has no
  per-user localized setting labels.

## Verification

```sh
bun run verify
# Optional real released-server smoke test, using an isolated temporary directory:
bun scripts/smoke-release.ts /path/to/sharkord-linux-x64-v0.0.35
```

See [test evidence](docs/TESTING.md) for what was executed and what still needs
a real microphone/WebRTC end-to-end check.

## Development and license

See [CONTRIBUTING.md](CONTRIBUTING.md) for development and release instructions,
and [docs/RELEASE.md](docs/RELEASE.md) for the released-host compatibility audit.

Licensed under [GPL-3.0-only](LICENSE). Vendored Sharkord code retains its MIT
license; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
