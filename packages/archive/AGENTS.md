# Archive workspace

- Import public archive modules through `drone-path-archive/<module>`.
- Own recording discovery, incremental fingerprinting (`indexed-scan.ts`), the
  SQLite archive (`store.ts`), spatial/gaze/segment queries (`query.ts`), and
  combined map/track exports (`export-map.ts`, `export.ts`). Reuse
  `drone-path-core` for telemetry, spatial math, flight grouping, and shot
  segmentation.
- Keep unverified camera creation tags (`cameraCreationTime`) separate from
  filesystem timestamps (`mtimeMs`).
- Keep `ArchiveStore` schema migrations (`ARCHIVE_SCHEMA_VERSION`) deterministic
  and transactional.
- Verify with `npm run test:acceptance:archive`. Drivers live in
  `acceptance/archive/`.
