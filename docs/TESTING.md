# Testing

## Automated checks

```sh
bun install --frozen-lockfile
bun run verify
```

Verification checks formatting, TypeScript against the pinned Sharkord v0.0.35
SDK/schema, server and browser tests, and the production archive.
Packaging tests verify the archive layout, matching versions and included licenses.

The test host records mutations, messages and pushes. A simulated clock covers
channel deletion, cooldowns and grant expiration without wall-clock waits.
Happy DOM and a real React root execute the actual UI components.

| Area            | Coverage                                                                                                   |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| Lifecycle       | Creation timer, join cancellation, last-leave reset, zero delay, independent occupancy rechecks            |
| Deletion safety | Untracked channels protected, repeated signals/deletion, host errors, unload cleanup                       |
| Creation        | Permission/role gates, caps, durable cooldown, reuse, duplicate triggers, category-local numbering         |
| Startup         | Orphans, occupied channels, paced cleanup, elapsed timers, unavailable voice runtimes                      |
| Management      | Live authorization, renamed channels, optional protection, automatic ownership transfer                    |
| Admin delay     | Hidden from user panels; direct non-admin requests and revoked permissions rejected                        |
| Passwords       | One-way hashes, throttling, privacy, bypass rules, expiring single-use grants and invalidation             |
| Browser         | Click interception, no premature join, automatic entry, fallback, ambiguity, unload and stale-state repair |
| Dialogs         | HTML delete confirmation, cancel/Escape, focus restoration, errors and duplicate-click prevention          |
| Localization    | English/Russian key parity, client settings, live dialogs and localized action replies                     |

Use `bun test ./tests` to run only this project's tests. Vendored upstream tests
are intentionally not shipped.

## Optional official-server smoke test

Download the official **v0.0.35 Linux x64** binary, make it executable, then run:

```sh
bun run build
bun scripts/smoke-release.ts /path/to/sharkord-linux-x64-v0.0.35
```

The script verifies the release asset's SHA-256, extracts the actual archive,
and starts isolated loopback instances using temporary data. It checks plugin
loading and cold-boot cleanup of a tracked empty voice channel, while ensuring
an untracked channel survives. It never uses an existing Sharkord database.

Raw server output is suppressed because first-run logs contain an owner token.
Temporary data is removed on exit. Set `KEEP_SMOKE_DATA=1` to retain it, and
`TMPDIR` to choose a temporary root. The test uses ports 15491 and 15492.
The official release binary is not included in this repository.

See [RELEASE.md](RELEASE.md) for the release pin and source capability audit.

## Manual WebRTC check

The simulated browser does not implement WebRTC. The smoke test does not
authenticate browser clients or exercise media transport.

Before deploying, test with two real clients:

1. Enable the plugin, configure a lobby and allow actions/UI for both roles.
2. Create a channel, set a password, and connect the other user to another channel.
3. Click the protected channel: the existing call must remain connected.
4. Try an incorrect password, then a correct one after the indicated wait:
   the prompt must close and entry must complete without a second click.
5. Disconnect voice and repeat, verifying automatic entry from a disconnected state.
6. Lock the channel and verify it is absent from an unrelated user's listing.
7. Leave all temporary channels, check timed deletion, and test startup cleanup
   alongside any other plugins used by the deployment.

## Русское резюме

`bun run verify` проверяет форматирование, типы по SDK релиза v0.0.35, серверные
и браузерные тесты, затем создаёт архив. Тесты используют управляемое время,
записывающий симулятор сервера и Happy DOM с настоящим React root.

Необязательный smoke-тест запускает официальный бинарник с отдельными временными
данными и проверяет загрузку плагина и безопасное удаление отслеживаемого канала.
Вывод сервера скрыт из-за токена первого запуска. Для сохранения тестовых данных
задайте `KEEP_SMOKE_DATA=1`.

Перед эксплуатацией дополнительно проверьте настоящее WebRTC-соединение двумя
клиентами: сохранение текущего голоса при клике, автоматический вход после
пароля и отсутствие второго клика.
