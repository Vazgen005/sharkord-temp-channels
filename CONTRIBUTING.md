# Contributing

## Development

Install [Bun](https://bun.sh/) 1.4.4 or newer and `tar`, then run:

```sh
bun install --frozen-lockfile
bun run verify
```

Useful commands:

| Command                | Purpose                                                           |
| ---------------------- | ----------------------------------------------------------------- |
| `bun run format`       | Format project code and documentation, excluding vendored sources |
| `bun run format:check` | Check formatting                                                  |
| `bun run typecheck`    | Check against the pinned released Sharkord SDK                    |
| `bun test ./tests`     | Run server and DOM/React tests                                    |
| `bun run build`        | Create the installable archive in `dist/`                         |

Keep tests alongside behavior changes. Never trust client-side permission checks,
delete an untracked channel, log passwords, or infer empty occupancy from a failed
host read. Automatic localization follows Sharkord's client settings.

`vendor/` contains the pinned released SDK, not a second application.
Do not format it or update it from Sharkord's development branch. Preserve
upstream notices and update `docs/RELEASE.md` when changing the supported release.

The optional released-server smoke test is documented in [docs/TESTING.md](docs/TESTING.md).
Real WebRTC calls still need a manual check with two clients.

## Repository layout

- `src/server/`: channel lifecycle, authorization, settings and host integration.
- `src/client/`: graphical controls, password interception and host-themed styles.
- `src/shared.ts` and `src/i18n.ts`: shared contracts and English/Russian messages.
- `tests/`: recording host, simulated clock and executed browser tests.
- `scripts/`: build/packaging and isolated release smoke test.
- `vendor/`: released host source needed for type checking.

## Releasing

1. Update `version` in both `package.json` and `manifest.json`.
2. Update the changelog and supported-version documentation when necessary.
3. Run `bun run verify` and the released-server smoke test.
4. Create a GitHub release for the matching `vX.Y.Z` tag, and upload the
   `dist/temporary-channels-X.Y.Z.tar.gz` archive.
5. Keep the corresponding source tag available alongside the archive, including
   source files, vendored code, build scripts and lockfile, under GPL-3.0.
6. Remind users to restart Sharkord after installing the update.

Generated files and dependencies are ignored by Git. CI uploads the archive as a
workflow artifact; it does not automatically publish a release or push a tag.

## License

Contributions to this project are provided under **GPL-3.0-only**.
Third-party code retains its original license and notices.
