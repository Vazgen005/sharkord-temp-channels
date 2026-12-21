# Sharkord v0.0.35 release sources

Pinned commit: `0ab00eb30cfe7087b6c63fd7f96773974acac931`.

See `../docs/RELEASE.md` for source provenance, the barrel-export adaptation,
and released-host capability evidence. Original license is in `LICENSE`.
These sources are used directly for the plugin's typecheck and enum bundling.
Unused upstream tests, fixtures and the application-router re-export are omitted.
The shared package metadata preserves upstream's `sideEffects: false` so unused
host code can be removed from production bundles.
