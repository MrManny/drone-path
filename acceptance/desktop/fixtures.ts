import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { scanArchive } from 'drone-path-archive/indexed-scan';
import { requireFfmpegTools } from 'drone-path-core/ffmpeg';
import { resolveFfmpegTools } from 'drone-path-core/ffmpeg-tools';
import type { Bbox } from 'drone-path-core/geo';

import { resolveRoute } from '../shared/locations.js';
import type { RouteWaypoint } from '../shared/locations.js';

export interface DesktopClipFixture {
  recording: string;
  route: string;
  filePath: string;
  waypoints: readonly RouteWaypoint[];
  bbox: Bbox;
}

export interface DesktopFixtureWorkspace {
  rootDir: string;
  recordingsDir: string;
  userDataDir: string;
  chromiumUserDataDir: string;
  archiveDbPath: string;
  tileCacheDir: string;
  env: Record<string, string>;
  clips: readonly DesktopClipFixture[];
  overallBounds: Bbox;
  dispose(): void;
}

function formatSrtTimestamp(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${pad2(h)}:${pad2(m)}:${pad2(s)},${pad3(ms)}`;
}

function buildSrtText(waypoints: readonly RouteWaypoint[]): string {
  const startMs = Date.parse('2026-06-15T10:00:00Z');
  return waypoints
    .map((point, index) => {
      const nextSec = waypoints[index + 1]?.tSec ?? point.tSec + 1;
      const absAlt = point.altAbs ?? 450;
      const relAlt = Math.max(10, absAlt - 400);
      const stamp = new Date(startMs + Math.round(point.tSec * 1000))
        .toISOString()
        .replace('T', ' ')
        .replace('Z', '');
      return [
        String(index + 1),
        `${formatSrtTimestamp(point.tSec)} --> ${formatSrtTimestamp(nextSec)}`,
        `<font size="28">FrameCnt: ${index * 30 + 1}, DiffTime: 33ms`,
        stamp,
        `[iso: 200] [shutter: 1/400.0] [fnum: 2.2] [ev: 0] [ct: 5200] ` +
          `[latitude: ${point.lat.toFixed(6)}] [longitude: ${point.lon.toFixed(6)}] ` +
          `[rel_alt: ${relAlt.toFixed(3)} abs_alt: ${absAlt.toFixed(3)}]</font>`,
        '',
      ].join('\n');
    })
    .join('\n');
}

function computeBbox(waypoints: readonly RouteWaypoint[]): Bbox {
  const lats = waypoints.map((p) => p.lat);
  const lons = waypoints.map((p) => p.lon);
  return {
    minLat: Math.min(...lats),
    maxLat: Math.max(...lats),
    minLon: Math.min(...lons),
    maxLon: Math.max(...lons),
  };
}

function mergeBboxes(boxes: readonly Bbox[]): Bbox {
  return {
    minLat: Math.min(...boxes.map((b) => b.minLat)),
    maxLat: Math.max(...boxes.map((b) => b.maxLat)),
    minLon: Math.min(...boxes.map((b) => b.minLon)),
    maxLon: Math.max(...boxes.map((b) => b.maxLon)),
  };
}

function generateSampleMp4(ffmpegPath: string, outPath: string, durationSec: number): void {
  execFileSync(
    ffmpegPath,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=c=0x1e293b:s=320x180:r=30:d=${durationSec}`,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      outPath,
    ],
    { stdio: 'pipe' },
  );
}

export async function createDesktopFixtureWorkspace(
  entries: ReadonlyArray<{ recording: string; route: string }>,
): Promise<DesktopFixtureWorkspace> {
  if (entries.length === 0) {
    throw new Error('desktop fixture workspace requires at least one recording');
  }

  const rootDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dronepath-acc-desktop-')));
  const recordingsDir = path.join(rootDir, 'recordings');
  const localAppData = path.join(rootDir, 'localappdata');
  const xdgDataHome = path.join(rootDir, 'xdg-data');
  const xdgConfigHome = path.join(rootDir, 'xdg-config');
  const xdgCacheHome = path.join(rootDir, 'xdg-cache');
  const chromiumUserDataDir = path.join(rootDir, 'chromium-user-data');
  const userDataDir = path.join(localAppData, 'drone-path');
  const archiveDbDir = path.join(
    process.platform === 'win32' ? localAppData : xdgDataHome,
    'drone-path',
  );
  const archiveDbPath = path.join(archiveDbDir, 'archive.sqlite');
  const tileCacheDir = path.join(rootDir, 'tiles');

  for (const dir of [
    recordingsDir,
    userDataDir,
    archiveDbDir,
    xdgConfigHome,
    xdgCacheHome,
    chromiumUserDataDir,
    tileCacheDir,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const tools = resolveFfmpegTools({ ffmpeg: null, ffprobe: null });
  await requireFfmpegTools(tools);

  const templateMp4 = path.join(rootDir, '_template.mp4');
  generateSampleMp4(tools.ffmpeg, templateMp4, 2);

  const clips: DesktopClipFixture[] = entries.map((entry, index) => {
    const waypoints = resolveRoute(entry.route);
    const filePath = path.join(recordingsDir, entry.recording);
    fs.copyFileSync(templateMp4, filePath);
    const srtPath = filePath.replace(/\.mp4$/i, '.srt');
    fs.writeFileSync(srtPath, buildSrtText(waypoints), 'utf8');
    const stamp = new Date(Date.parse('2026-06-15T10:00:00Z') + index * 60_000);
    fs.utimesSync(filePath, stamp, stamp);
    fs.utimesSync(srtPath, stamp, stamp);
    return {
      recording: entry.recording,
      route: entry.route,
      filePath,
      waypoints,
      bbox: computeBbox(waypoints),
    };
  });
  fs.rmSync(templateMp4, { force: true });

  await scanArchive([recordingsDir], {
    db: archiveDbPath,
    recurse: true,
    prune: true,
    getTools: async () => tools,
  });

  fs.writeFileSync(
    path.join(userDataDir, 'state.json'),
    JSON.stringify({ version: 1, language: 'en', archiveRoots: [recordingsDir] }, null, 2) + '\n',
    'utf8',
  );
  fs.writeFileSync(
    path.join(userDataDir, '.dronepath.json'),
    JSON.stringify({ tileCache: tileCacheDir }, null, 2) + '\n',
    'utf8',
  );

  const allowedEnvKeys = new Set([
    'PATH',
    'PATHEXT',
    'SYSTEMROOT',
    'COMSPEC',
    'WINDIR',
    'TMP',
    'TEMP',
    'TMPDIR',
    'DISPLAY',
    'WAYLAND_DISPLAY',
    'XAUTHORITY',
    'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS',
    'LANG',
    'LC_ALL',
    'TERM',
    'TZ',
    'CI',
    'NO_COLOR',
    'FORCE_COLOR',
    'COLORTERM',
    'DRONEPATH_FFMPEG',
    'DRONEPATH_FFPROBE',
  ]);
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && allowedEnvKeys.has(key.toUpperCase())) {
      env[key] = value;
    }
  }
  env['HOME'] = rootDir;
  env['USERPROFILE'] = rootDir;
  env['LOCALAPPDATA'] = localAppData;
  env['APPDATA'] = localAppData;
  env['XDG_DATA_HOME'] = xdgDataHome;
  env['XDG_CONFIG_HOME'] = xdgConfigHome;
  env['XDG_CACHE_HOME'] = xdgCacheHome;
  env['DRONEPATH_TILE_CACHE'] = tileCacheDir;

  return {
    rootDir,
    recordingsDir,
    userDataDir,
    chromiumUserDataDir,
    archiveDbPath,
    tileCacheDir,
    env,
    clips,
    overallBounds: mergeBboxes(clips.map((clip) => clip.bbox)),
    dispose() {
      fs.rmSync(rootDir, { recursive: true, force: true });
    },
  };
}
