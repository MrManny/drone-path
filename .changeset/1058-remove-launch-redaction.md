---
"drone-path-core": major
"drone-path-archive": major
"drone-path": major
"drone-path-desktop": major
---

**Breaking change:** Removed launch-privacy redaction across Core, Archive, CLI, and Desktop:

- Removed the `drone-path-core/launch-redaction` subpath export (`launchRedactor`, `launchRedactionMask`, `RedactionMask`).
- Removed `redactLaunchM` from `drone-path-archive/export` (`exportArchiveMap`, `exportArchiveTracks`) and the `redact` mode / launch-endpoint lookup from `ArchiveStore.readExportCandidates`.
- Removed the `--redact-launch <m>` CLI option from `drone-path archive export-map` and `drone-path archive export-tracks`.
- Removed the **Hide Takeoff & Landing Zones** slider, privacy zone halos, redaction status pills, and redaction-based disabling of **Camera view cones** from Desktop's **Share & Connect** view (keeping the live export map preview).
