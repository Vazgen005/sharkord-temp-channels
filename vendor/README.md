# Sharkord v0.0.34 release sources

Pinned commit: `861725e8368a5a88f439d767d118985384dc44ec`.

See `../docs/RELEASE.md` for source provenance, the barrel-export adaptation,
and released-host capability evidence. Original license is in `LICENSE`.
These sources are used directly for the plugin's typecheck and enum bundling.
Unused upstream tests, fixtures and the application-router re-export are omitted.
The shared package metadata preserves upstream's `sideEffects: false` so unused
host code can be removed from production bundles.
