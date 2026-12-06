# App icon artwork

Source artwork and derived platform formats for the desktop app icon.

## Files

- `icon-master.svg` — 512x512 vector source with a coral drone rotated 30°
  clockwise about its center on a charcoal badge.
- `icon-master.png` — 512x512 RGBA master rasterized from the SVG, keeping the
  artwork's own alpha shape and IHDR/IDAT/IEND chunks only. Replace these two
  to rebrand, then re-derive.
- `icons/<n>x<n>.png` — 16 to 512 from the master (512 carries the master's
  pixels); the Linux icon set (`linux.icon` in `electron-builder.yml`).
- `icon.ico` — Windows icon (`win.icon`), 16 to 256; the never-displayed
  256x256 entry is required by electron-builder's converter.
- `icon.ico` and `icons/256x256.png` are the runtime window icon
  (`../app/main.mjs`), listed in `files` because build resources are not packed
  into the app by default.

## Provenance

The maintainer supplied the drone artwork. The colors come from the Drone
Path palette. The artwork and its derived formats use the MIT project license.

## Deriving the platform formats

One-off steps; temporary tools live in the git-ignored `.scratch/` and are not
added to the project.

1. Rasterize `icon-master.svg` to 512x512 RGBA on a transparent background,
   for example with ImageMagick and its librsvg delegate:
   `magick -background none RSVG:build/icon-master.svg PNG32:build/icon-master.png`.
2. Python + Pillow: keep the raster's alpha, fill transparent pixels' RGB with
   the badge's `#232323` to keep non-premultiplied resamplers fringe-free; save
   with IHDR/IDAT/IEND only.
3. Resize with premultiplied-alpha Lanczos, clamping each pixel's alpha to its
   source-neighborhood min/max so resampling cannot ring outside the source's
   support.

From `apps/desktop`, pack with [`png-to-ico`](https://www.npmjs.com/package/png-to-ico) (MIT,
installed temporarily under `.scratch/`) via its array API. Its CLI packs one
file into fixed 16/32/48/256 sizes:

```js
import fs from 'node:fs';
import pngToIco from 'png-to-ico';

const buf = await pngToIco([
  'build/icons/16x16.png', 'build/icons/24x24.png', 'build/icons/32x32.png',
  'build/icons/48x48.png', 'build/icons/64x64.png', 'build/icons/128x128.png',
  'build/icons/256x256.png',
]);
fs.writeFileSync('build/icon.ico', buf);
```

Entries are 32-bit BMP + AND mask: the ICO embeds no PNG data and cannot carry
PNG metadata.

## Packaging checks

The `afterPack` hook requires the FFmpeg and FFprobe executables and the
platform's FFmpeg license under `resources/ff/`, then flips Electron security
fuses (`EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`, and
disables `RunAsNode`, `EnableNodeOptionsEnvironmentVariable`, and
`EnableNodeCliInspectArguments`) on the packaged executable before code signing.
The CI packaging smoke also checks that the ASAR contains the installed desktop
production dependencies, that each packaged module resolves the version it uses
in the workspace, that the compiled backend modules load without falling back
to workspace dependencies, and that the packaged binary carries those fuses
(`node apps/desktop/build/verify-fuses.cjs <binary>`). The FFmpeg download
package stays outside that graph because the app uses the executables bundled
in `resources/ff/`.

To inspect an unpacked Linux build from the repository root, run the ASAR
checker with the workspace's unpackaged Electron binary (`RunAsNode` stays
disabled on the packaged executable itself).

```sh
ELECTRON_RUN_AS_NODE=1 npm exec --workspace drone-path-desktop -- \
  electron build/verify-asar.cjs dist-electron/linux-unpacked/resources/app.asar
```

For Windows, set `ELECTRON_RUN_AS_NODE=1` in the shell and replace
`linux-unpacked` with `win-unpacked`.

## Windows code signing

Release builds in `.github/workflows/release.yml` pass `WIN_CSC_LINK` (a
base64-encoded Authenticode `.pfx` certificate) and `WIN_CSC_KEY_PASSWORD`
from repository secrets to `electron-builder`. When either `WIN_CSC_LINK` or
`CSC_LINK` is set, `build/electron-config.cjs` enables `win.forceCodeSigning`
and `electron-builder.yml` uses SHA-256 Authenticode digests and
`verifyUpdateCodeSignature: true` so `electron-updater` verifies downloaded
updates against the signing publisher. Local and unsigned CI smoke builds leave
both variables unset and skip signing.
