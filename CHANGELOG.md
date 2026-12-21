# Changelog

## 2.1.2

- Add an SVG logo with transparent corners to the Sharkord plugin menu.

## 2.1.1

- Replace the welcome bot message with a silent, localized banner above voice chat.

## 2.1.0

- Mark sidebar lobbies with a plus and join the created or reused room directly.
- Check lobby access server-side and report creation errors without leaving voice.

## 2.0.8

- Retry missed lobby moves for new and reused channels during the same lobby visit.
- Give new channels at least five seconds for the initial connection.

## 2.0.7

- Migrated to Sharkord v0.0.35 (SDK 3) and updated the channel management page.
- Builds now check the manifest against the vendored SDK version.

## 2.0.6

- GPL-3.0 licensing and preserved third-party notices in distribution archives.
- Formatting checks, contributor documentation and GitHub CI.
- Removed obsolete rewrite instructions and unused upstream tests/fixtures.
- Portable, isolated released-server smoke test.

## 2.0.5

- Join-to-create voice channels with persistent ownership and safe empty-channel cleanup.
- Sidebar page, administration tab and interactive welcome-message panels.
- Password protection with server-side scrypt verification and automatic client entry.
- Theme-aware controls and HTML deletion confirmation.
- English/Russian localization follows Sharkord client settings.
- Channel IDs, age and manual ownership transfer are not shown in user controls.
- Delete delay configuration is restricted to the administration tab and server-checked permissions.
- Builds target Sharkord v0.0.34 (SDK 2); distribution is a single `.tar.gz` archive.
