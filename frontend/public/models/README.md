# Anatomy model import

No third-party anatomy model is bundled. The app draws its own simplified procedural model.

To use a licensed model, save it here as `anatomy.glb` and record its source and licence in `docs/ASSET_LICENSES.md`.
Name mesh or group nodes with these prefixes so they can be selected: `heart`, `brain`, `eyes`, `lungs`, `muscles`,
`skin`, `circulatory`, `respiratory`, `nervous`, `skeletal` (for example `heart_left_ventricle`).
Models must not use Draco/Meshopt decoders loaded from a CDN, so that the lab works offline.
