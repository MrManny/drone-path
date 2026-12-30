import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { _electron } from 'playwright-core';
import type { ElectronApplication, Locator, Page } from 'playwright-core';

import { haversineM, project } from 'drone-path-core/geo';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import { solidPng } from 'drone-path-engine/png';

import { resolveLocation } from '../shared/locations.js';
import { REPO_ROOT } from '../shared/paths.js';
import type { RouteWaypoint } from '../shared/locations.js';
import { timelineLabel } from '../shared/timeline-label.js';
import { CLIP_FPS } from './fixtures.js';
import type { DesktopClipFixture, DesktopFixtureWorkspace } from './fixtures.js';
import {
  bboxCenter,
  bboxContains,
  bboxIntersects,
  computeFitBoundsZoom,
  describeViewport,
  distanceToSegmentPx,
  findMapDragStartInPage,
  isInsideCanvas,
  probeVectorCanvasInPage,
  readViewportInPage,
  routeSamples,
  sameViewport,
  toCanvasPoint,
  toPagePoint,
  vectorCanvasHasInkInPage,
  viewBounds,
} from './mapview.js';
import type { MapViewport, ScreenPoint } from './mapview.js';
import { anyTranslationOf } from './locales.js';
import { answerNativeDialog, installNativeDialogs, unusedDialogAnswers } from './nativedialogs.js';

const MAIN_SCRIPT = path.join(REPO_ROOT, 'apps', 'desktop', 'app', 'main.mjs');
const PERFORMANCE_PRELOAD = path.join(import.meta.dirname, 'performancepreload.js');
const require = createRequire(import.meta.url);
const POINT_MARKER_FILL: readonly [number, number, number] = [0xe8, 0x7f, 0x54];
const POINT_MARKER_RING: readonly [number, number, number] = [0xe8, 0xe8, 0xe8];
const VIEW_FIT_PADDING_PX = 48;
const VIEW_FIT_MAX_ZOOM = 16;
// Leaflet ignores mouse movement below its 3 px drag threshold. Allow for fractional coordinates.
const PAN_CENTER_TOLERANCE_PX = 4;

// Wait tiers: retune these for slow CI runners instead of the call sites.
const UI_WAIT_MS = 10_000;
const VIEW_RESTORE_WAIT_MS = 5_000;
const SLOW_UI_WAIT_MS = 15_000;
const NAVIGATION_WAIT_MS = 20_000;
const REVIEW_DRAG_PX = 40;
/** A seek lands mid-frame, so the timestamp sits within about a frame of the target. */
const REVIEW_FRAME_TOLERANCE_SEC = 0.1;
/** While playing, the drawn marker lags the media clock, so a click can land a few frames early. */
const REVIEW_PLAYBACK_AIM_SEC = 0.25;
const STARTUP_WAIT_MS = 30_000;
const LAUNCH_WAIT_MS = 45_000;
const TRACK_EXPORT_WAIT_MS = 60_000;
const EXPORT_WAIT_MS = 180_000;
const DIAGNOSTICS_WAIT_MS = 5_000;

// Fixed pauses tuned against UI timings; ArchiveMap's VIEWPORT_DEBOUNCE_MS is 180 ms.
const MAP_SETTLE_PAUSE_MS = 300;
const VIEWPORT_DEBOUNCE_SETTLE_MS = 600;
const DRAG_HOLD_MS = 350;
const DRAG_GAP_MS = 150;
const SCROLL_SETTLE_MS = 150;

export type MainPaneContent = 'map' | 'player';

interface LibrarySnapshot {
  roots: string[];
  recordings: string[];
}

interface ExplorerContext {
  view: MapViewport;
  library: LibrarySnapshot;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function colorNear(actual: readonly number[], expected: readonly number[], tolerance = 40): boolean {
  return expected.every((channel, index) => Math.abs((actual[index] ?? 0) - channel) <= tolerance);
}

async function poll<T>(
  description: string,
  attempt: () => Promise<T | null | undefined | false>,
  timeoutMs = UI_WAIT_MS,
  intervalMs = 150,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  for (;;) {
    try {
      const value = await attempt();
      if (value !== null && value !== undefined && value !== false) return value;
    } catch (cause) {
      lastError = cause;
    }
    if (Date.now() >= deadline) {
      const detail = lastError instanceof Error ? `: ${lastError.message}` : '';
      throw new Error(`timed out waiting for ${description}${detail}`, lastError ? { cause: lastError } : undefined);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

function parseGpxTracks(xml: string): LatLon[][] {
  const tracks: LatLon[][] = [];
  for (const [, body] of xml.matchAll(/<trk>([\s\S]*?)<\/trk>/g)) {
    const points: LatLon[] = [];
    for (const [, lat, lon] of body.matchAll(/<trkpt lat="([-\d.]+)" lon="([-\d.]+)"/g)) {
      points.push({ lat: Number(lat), lon: Number(lon) });
    }
    tracks.push(points);
  }
  return tracks;
}

/** Exported tracks may be simplified, so every exported point must lie on the route and reach both of its ends. */
function trackFollowsClip(track: readonly LatLon[], clip: DesktopClipFixture): boolean {
  if (track.length === 0) return false;
  const ends = [clip.waypoints[0], clip.waypoints[clip.waypoints.length - 1]];
  return track.every((point) => routeDistanceM(point, clip.waypoints) <= 25) &&
    ends.every((end) => track.some((point) => haversineM(point, end) <= 25));
}

interface ReviewMapView {
  markerX: number;
  markerY: number;
  metersPerPx: number;
  mediaTime: number;
  /** One snapshot is self-consistent; while playing the map never settles. */
  playing: boolean;
}

/** The fixture position at `tSec`, interpolated the way telemetry fills frames between SRT fixes. */
function routePositionAt(route: readonly RouteWaypoint[], tSec: number): LatLon {
  const next = route.findIndex((point) => point.tSec >= tSec);
  if (next <= 0) return next === 0 ? route[0] : route[route.length - 1];
  const a = route[next - 1];
  const b = route[next];
  const f = (tSec - a.tSec) / (b.tSec - a.tSec);
  return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f };
}

function routeDistanceM(point: LatLon, route: readonly LatLon[]): number {
  let best = Infinity;
  for (const [index, start] of route.entries()) {
    const end = route[index + 1] ?? start;
    for (let step = 0; step <= 20; step += 1) {
      const t = step / 20;
      best = Math.min(best, haversineM(point, {
        lat: start.lat + (end.lat - start.lat) * t,
        lon: start.lon + (end.lon - start.lon) * t,
      }));
    }
  }
  return best;
}

export class DesktopAppDriver {
  private workspace: DesktopFixtureWorkspace | null = null;
  private app: ElectronApplication | null = null;
  private page: Page | null = null;
  private selectedRecording: string | null = null;
  private launchPid: number | null = null;
  private launchMarker: string | null = null;
  private contextBefore: ExplorerContext | null = null;
  private sidepaneScrollBefore: number | null = null;
  private pipBoundsBefore: { x: number; y: number; width: number; height: number } | null = null;
  private pipMovedBounds: { x: number; y: number; width: number; height: number } | null = null;
  private reviewCameraCentroidBefore: { x: number; y: number } | null = null;
  private readonly mainStderrLines: string[] = [];
  private readonly rendererLogLines: string[] = [];

  attachWorkspace(workspace: DesktopFixtureWorkspace): void {
    this.workspace = workspace;
  }

  requireWorkspace(): DesktopFixtureWorkspace {
    if (!this.workspace) throw new Error('desktop fixture workspace has not been prepared');
    return this.workspace;
  }

  private requirePage(): Page {
    if (!this.page) throw new Error('desktop application has not been launched');
    return this.page;
  }

  private requireApp(): ElectronApplication {
    if (!this.app) throw new Error('desktop application has not been launched');
    return this.app;
  }

  private findClip(recordingName: string): DesktopClipFixture {
    return this.requireWorkspace().findClip(recordingName);
  }

  private sidepane(): Locator {
    return this.requirePage().locator('.archive-sidebar');
  }

  private mapCanvas(): Locator {
    return this.requirePage().getByTestId('archive-map-canvas');
  }

  // ---- Launch and lifecycle ------------------------------------------------

  async launch(): Promise<void> {
    const workspace = this.requireWorkspace();
    const executablePath = require('electron') as string;
    workspace.seedMapTiles();

    const app = await _electron.launch({
      executablePath,
      args: ['-r', PERFORMANCE_PRELOAD, MAIN_SCRIPT, `--user-data-dir=${workspace.chromiumUserDataDir}`],
      cwd: REPO_ROOT,
      env: workspace.env,
      timeout: LAUNCH_WAIT_MS,
    });
    this.app = app;
    this.launchPid = app.process().pid ?? null;

    app.process().stderr?.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        if (line.length > 0) this.mainStderrLines.push(line);
      }
    });

    const placeholderTileBase64 = solidPng('#1b2430', 256).toString('base64');
    await app.evaluate((_electronModule, tileBase64) => {
      const bytes = Buffer.from(tileBase64, 'base64');
      const blockedUrls: string[] = [];
      (globalThis as Record<string, unknown>).__blockedExternalUrls = blockedUrls;
      globalThis.fetch = async (input: string | URL | Request) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (/\/\d+\/\d+\/\d+\.png(?:\?|$)/u.test(url)) {
          return new Response(bytes, { status: 200, headers: { 'Content-Type': 'image/png' } });
        }
        blockedUrls.push(url);
        return new Response('offline acceptance test', { status: 503 });
      };
    }, placeholderTileBase64);
    await installNativeDialogs(app);
    await this.assertSystemLocale(app, workspace.systemLocale);

    const page = await app.firstWindow({ timeout: LAUNCH_WAIT_MS });
    this.page = page;
    page.on('console', (msg) => {
      this.rendererLogLines.push(`[console:${msg.type()}] ${msg.text()}`);
    });
    page.on('pageerror', (err) => {
      this.rendererLogLines.push(`[pageerror] ${err.stack ?? err.message}`);
    });

    await page.waitForLoadState('domcontentloaded');
    await this.sidepane().waitFor({ state: 'visible', timeout: STARTUP_WAIT_MS });
    await this.mapCanvas().waitFor({ state: 'visible', timeout: STARTUP_WAIT_MS });

    if (workspace.watchedRoots.length === 0) {
      await page.locator('.archive-onboarding').waitFor({ state: 'visible', timeout: STARTUP_WAIT_MS });
    } else {
      await this.waitForRecordingCount(workspace.indexedClips.length);
    }
    await this.waitForMapSettled();
    this.launchMarker = `launch-${Date.now()}`;
    await page.evaluate((marker) => {
      window.__acceptanceLaunchMarker = marker;
    }, this.launchMarker);
  }

  private async assertSystemLocale(app: ElectronApplication, expected: string | null): Promise<void> {
    if (expected === null) return;
    const languages = await app.evaluate(({ app: electronApp }) => electronApp.getPreferredSystemLanguages());
    const primary = languages[0] ? new Intl.Locale(languages[0]).language : null;
    if (primary !== expected) {
      throw new Error(`expected the system language to be '${expected}', Electron reports ${JSON.stringify(languages)}`);
    }
  }

  async relaunch(): Promise<void> {
    await this.closeApp();
    await this.launch();
  }

  private async waitForRecordingCount(count: number, timeout = STARTUP_WAIT_MS): Promise<void> {
    const label = new RegExp(`· ${count} clips?$`);
    await this.requirePage().locator('.desktop-folders-trigger-summary').filter({ hasText: label }).waitFor({ timeout });
  }

  private async waitForScanIdle(): Promise<void> {
    await this.requirePage()
      .locator('[role="status"]')
      .filter({ hasText: /^Scanning…/ })
      .waitFor({ state: 'hidden', timeout: STARTUP_WAIT_MS })
      .catch(() => undefined);
  }

  /** Waits for initial map setup and the startup scan so fitBounds and vector paths are stable. */
  private async waitForMapSettled(): Promise<void> {
    const page = this.requirePage();
    await page.getByText('Preparing map…').waitFor({ state: 'hidden', timeout: STARTUP_WAIT_MS }).catch(() => undefined);
    await this.waitForScanIdle();
    await this.readViewport();
    await page.waitForTimeout(MAP_SETTLE_PAUSE_MS);
  }

  async assertNotRestarted(): Promise<void> {
    const app = this.requireApp();
    const page = this.requirePage();
    if (page.isClosed()) throw new Error('the Drone Path window was closed');
    if (app.process().pid !== this.launchPid || app.process().exitCode !== null) {
      throw new Error('Drone Path Desktop was restarted');
    }
    const marker = await page.evaluate(() => window.__acceptanceLaunchMarker ?? null);
    if (marker !== this.launchMarker) throw new Error('the Drone Path window was reloaded');
  }

  // ---- Map viewport --------------------------------------------------------

  async readViewport(): Promise<MapViewport> {
    const page = this.requirePage();
    let previous: MapViewport | null = null;
    return poll('a settled Archive map viewport', async () => {
      const current = await page.evaluate(readViewportInPage);
      const settled = current !== null && previous !== null && sameViewport(previous, current, 0.5) ? current : null;
      previous = current;
      return settled;
    }, SLOW_UI_WAIT_MS, 200);
  }

  private async rememberExplorerContext(): Promise<void> {
    if (!(await this.mapCanvas().isVisible().catch(() => false))) return;
    this.contextBefore = { view: await this.readViewport(), library: await this.librarySnapshot() };
  }

  private async librarySnapshot(): Promise<LibrarySnapshot> {
    return this.requirePage().evaluate(async () => {
      const api = window.dronepath!;
      const roots = [...(await api.listArchiveRoots())].sort();
      const result = await api.queryArchive();
      const recordings = result.flights.flatMap((flight) => flight.clips.map((clip) => clip.path)).sort();
      return { roots, recordings };
    });
  }

  private requireContextBefore(): ExplorerContext {
    if (!this.contextBefore) throw new Error('no Archive map view was recorded before leaving the map');
    return this.contextBefore;
  }

  async assertSameMapViewAsBefore(): Promise<void> {
    const before = this.requireContextBefore().view;
    await this.mapCanvas().waitFor({ state: 'visible', timeout: NAVIGATION_WAIT_MS });
    let after: MapViewport | null = null;
    try {
      await poll('the Archive map to restore its view', async () => {
        after = await this.readViewport();
        // Leaflet re-centers by a pixel or two when the restored map pane settles its size.
        return sameViewport(before, after, 4);
      }, VIEW_RESTORE_WAIT_MS);
    } catch (cause) {
      const actual = after ? describeViewport(after) : 'unknown';
      throw new Error(`expected the Archive map at ${describeViewport(before)}, got ${actual}`, { cause });
    }
  }

  async assertLibrarySameAsBefore(): Promise<void> {
    const before = this.requireContextBefore().library;
    const after = await this.librarySnapshot();
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      throw new Error(`expected watched folders and recordings ${JSON.stringify(before)}, got ${JSON.stringify(after)}`);
    }
  }

  private async pageXY(point: LatLon): Promise<{ view: MapViewport; page: ScreenPoint }> {
    const view = await this.readViewport();
    const local = toCanvasPoint(view, point);
    if (!isInsideCanvas(view, local, 1)) {
      throw new Error(`${point.lat}, ${point.lon} is outside the Archive map view (${describeViewport(view)})`);
    }
    return { view, page: toPagePoint(view, point) };
  }

  async panAndZoomToBounds(bounds: Bbox): Promise<void> {
    const page = this.requirePage();
    const first = await this.readViewport();
    const targetZoom = computeFitBoundsZoom(bounds, first.width, first.height, VIEW_FIT_PADDING_PX, VIEW_FIT_MAX_ZOOM);
    const center = bboxCenter(bounds);
    await this.panTo(center);
    await this.zoomArchiveMapTo(targetZoom);
    await this.panTo(center);
    // Let debounced viewport consumers (map-view filter, detail queries) catch up.
    await page.waitForTimeout(VIEWPORT_DEBOUNCE_SETTLE_MS);
  }

  async zoomArchiveMapTo(targetZoom: number): Promise<void> {
    const page = this.requirePage();
    for (let guard = 0; guard < 24; guard += 1) {
      const view = await this.readViewport();
      if (view.zoom === targetZoom) return;
      const button = view.zoom < targetZoom ? 'Zoom in' : 'Zoom out';
      await page.getByRole('button', { name: button, exact: true }).click();
      await poll(`the Archive map to leave zoom ${view.zoom}`, async () => (await this.readViewport()).zoom !== view.zoom);
    }
    throw new Error(`could not reach Archive map zoom ${targetZoom}`);
  }

  private async panTo(center: LatLon): Promise<void> {
    const page = this.requirePage();
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const view = await this.readViewport();
      const target = project(center.lon, center.lat, view.zoom);
      let dx = view.centerX - target.x;
      let dy = view.centerY - target.y;
      const maxStep = Math.min(view.width, view.height) / 3;
      let distance = Math.hypot(dx, dy);
      if (distance <= PAN_CENTER_TOLERANCE_PX) return;
      while (distance > PAN_CENTER_TOLERANCE_PX) {
        const scale = Math.min(1, maxStep / distance);
        const stepX = dx * scale;
        const stepY = dy * scale;
        // A previous drag can move a recording or cluster button under the pointer.
        const start = await page.evaluate(findMapDragStartInPage, view);
        if (!start) throw new Error('could not find a clear drag start on the Archive map');
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(start.x + stepX, start.y + stepY, { steps: 12 });
        // Holding still before release keeps Leaflet from adding inertia.
        await page.waitForTimeout(DRAG_HOLD_MS);
        await page.mouse.up();
        dx -= stepX;
        dy -= stepY;
        distance = Math.hypot(dx, dy);
        await page.waitForTimeout(DRAG_GAP_MS);
      }
    }
    const view = await this.readViewport();
    const target = project(center.lon, center.lat, view.zoom);
    if (Math.hypot(view.centerX - target.x, view.centerY - target.y) > PAN_CENTER_TOLERANCE_PX) {
      throw new Error(`could not pan the Archive map to ${center.lat}, ${center.lon} (got ${describeViewport(view)})`);
    }
  }

  async assertMapFrames(clips: readonly DesktopClipFixture[]): Promise<void> {
    const bounds = viewBounds(await this.readViewport());
    for (const clip of clips) {
      if (!bboxContains(bounds, clip.bbox)) throw new Error(`the Archive map does not frame '${clip.recording}'`);
    }
  }

  async assertBoundsOutsideView(bounds: Bbox): Promise<void> {
    const view = await this.readViewport();
    if (bboxIntersects(viewBounds(view), bounds)) {
      throw new Error(`expected the area to be outside the Archive map view (${describeViewport(view)})`);
    }
  }

  // ---- Map paths and point search -----------------------------------------

  private async probe(points: readonly ScreenPoint[], radius = 1): Promise<Array<[number, number, number, number]>> {
    return this.requirePage().evaluate(probeVectorCanvasInPage, points.map(({ x, y }) => ({ x, y, radius })));
  }

  private async mappedState(expected: readonly DesktopClipFixture[], exclusive: boolean): Promise<string | null> {
    const workspace = this.requireWorkspace();
    const view = await this.readViewport();
    for (const clip of expected) {
      const samples = routeSamples(clip.waypoints)
        .map((point) => toCanvasPoint(view, point))
        .filter((point) => isInsideCanvas(view, point, 2));
      // Paths beyond the current view cannot be observed; the sidepane list still covers them.
      if (samples.length === 0) continue;
      const pixels = await this.probe(samples.map((point) => ({ x: point.x + view.left, y: point.y + view.top })));
      const inked = pixels.filter((pixel) => pixel[3] > 0).length;
      if (inked < Math.ceil(samples.length * 0.6)) return `'${clip.recording}' has no flight path on the Archive map`;
    }
    if (!exclusive) return null;

    const expectedSegments = expected.flatMap((clip) => {
      const points = clip.waypoints.map((point) => toCanvasPoint(view, point));
      return points.slice(1).map((point, index) => [points[index], point] as const);
    });
    const names = new Set(expected.map((clip) => clip.recording));
    for (const clip of workspace.indexedClips.filter((candidate) => !names.has(candidate.recording))) {
      const samples = routeSamples(clip.waypoints)
        .map((point) => toCanvasPoint(view, point))
        .filter((point) => isInsideCanvas(view, point, 2))
        .filter((point) => expectedSegments.every(([a, b]) => distanceToSegmentPx(point, a, b) > 8));
      if (samples.length === 0) continue;
      const pixels = await this.probe(samples.map((point) => ({ x: point.x + view.left, y: point.y + view.top })));
      if (pixels.some((pixel) => pixel[3] > 0)) return `'${clip.recording}' is still drawn on the Archive map`;
    }
    return null;
  }

  async assertMapped(recordings: readonly string[], exclusive: boolean): Promise<void> {
    const clips = recordings.map((name) => this.findClip(name));
    let problem: string | null = null;
    try {
      await poll('the Archive map paths', async () => {
        problem = await this.mappedState(clips, exclusive);
        return problem === null;
      });
    } catch (cause) {
      throw new Error(problem ?? 'the Archive map paths did not match', { cause });
    }
  }

  async assertNoFlightPaths(): Promise<void> {
    const page = this.requirePage();
    await poll('the Archive map to clear its flight paths', async () => !(await page.evaluate(vectorCanvasHasInkInPage)));
  }

  async selectFlightPathOnMap(recordingName: string): Promise<void> {
    const clip = this.findClip(recordingName);
    const midpoint = clip.waypoints[Math.floor(clip.waypoints.length / 2)];
    const { page: target } = await this.pageXY(midpoint);
    await this.requirePage().mouse.click(Math.round(target.x), Math.round(target.y));
    this.selectedRecording = recordingName;
  }

  async assertRecordingStart(recordingName: string): Promise<void> {
    const clip = this.findClip(recordingName);
    const marker = this.requirePage().getByRole('button', { name: `Recording start: ${recordingName}`, exact: true });
    await marker.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    const { page: expected } = await this.pageXY(clip.waypoints[0]);
    const box = await marker.boundingBox();
    // Tile-derived viewport and Leaflet marker positions each round to CSS pixels.
    if (!box || Math.hypot(box.x + box.width / 2 - expected.x, box.y + box.height / 2 - expected.y) > 3) {
      throw new Error(`start bubble for ${recordingName} is not at its first GPS position: expected ${JSON.stringify(expected)}, found ${JSON.stringify(box)}`);
    }
    const visibleDiameter = await marker.evaluate((button) => Number.parseFloat(getComputedStyle(button, '::before').width));
    if (visibleDiameter < 12) throw new Error(`start bubble for ${recordingName} is too small to see`);
  }

  async selectRecordingStart(recordingName: string): Promise<void> {
    const marker = this.requirePage().getByRole('button', { name: `Recording start: ${recordingName}`, exact: true });
    await marker.focus();
    await marker.press('Enter');
    await poll('the start bubble to be selected', async () => (await marker.getAttribute('aria-pressed')) === 'true');
    this.selectedRecording = recordingName;
  }

  async expandStartBubble(recordingCount: number): Promise<void> {
    const page = this.requirePage();
    const group = this.mapCanvas().getByRole('button', { name: `${recordingCount} recordings`, exact: true });
    await group.focus();
    await page.keyboard.press('Enter');
    await group.waitFor({ state: 'detached', timeout: UI_WAIT_MS });
  }

  async assertRecordingStartFocused(recordingName: string): Promise<void> {
    await this.assertRecordingStart(recordingName);
    const page = this.requirePage();
    const activeLabel = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
    if (activeLabel !== `Recording start: ${recordingName}`) {
      throw new Error(`expected focus on the start of ${recordingName}, got ${activeLabel ?? 'no labeled control'}`);
    }
  }

  async activateFocusedControl(): Promise<void> {
    await this.requirePage().keyboard.press('Enter');
  }

  async assertRecordingSelected(recordingName: string): Promise<void> {
    const page = this.requirePage();
    const clip = this.findClip(recordingName);
    const clipButton = page.locator(`[data-archive-clip="${clip.filePath.replace(/\\/g, '\\\\')}"][data-selected="true"]`);
    await clipButton.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async openSelectedRecordingFromMap(): Promise<void> {
    const page = this.requirePage();
    const recordingName = this.selectedRecording;
    if (!recordingName) {
      throw new Error('no recording has been selected on the Archive map');
    }
    await this.rememberExplorerContext();

    const panel = this.landmarkPanel();
    if (await panel.isVisible().catch(() => false)) {
      await this.openRecordingFromPointPopover(recordingName);
    } else {
      await page.locator('.archive-map-open-btn').click({ timeout: UI_WAIT_MS });
    }
    await this.assertPlayerOpen(recordingName);
  }

  private landmarkPanel(): Locator {
    return this.sidepane().locator('.atlas-landmark-panel');
  }

  private landmarkShotButton(recordingName: string): Locator {
    return this.landmarkPanel()
      .locator('.atlas-landmark-list .atlas-landmark-card')
      .filter({ has: this.requirePage().locator('.atlas-landmark-filename', { hasText: new RegExp(`^${escapeRegExp(recordingName)}$`) }) })
      .first();
  }

  private landmarkNearbyButton(recordingName: string): Locator {
    return this.landmarkPanel()
      .locator('.atlas-landmark-nearby-list .atlas-landmark-nearby-card')
      .filter({ has: this.requirePage().locator('.atlas-landmark-filename', { hasText: new RegExp(`^${escapeRegExp(recordingName)}$`) }) })
      .first();
  }

  async startPointSearch(): Promise<void> {
    // Clicking the map opens the Landmark Shots drawer directly without a tab switch.
    await this.mapCanvas().waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async clickLocationOnMap(locationName: string): Promise<void> {
    const location = resolveLocation(locationName);
    const { page: target } = await this.pageXY(location);
    await this.requirePage().mouse.click(Math.round(target.x), Math.round(target.y));
    const appeared = await this.landmarkPanel().waitFor({ state: 'visible', timeout: 800 }).then(() => true).catch(() => false);
    if (!appeared) {
      // A flight track polyline directly over the target intercepts mouse clicks; center and drop the pin via keyboard.
      await this.panTo(location);
      const canvas = this.mapCanvas();
      await canvas.focus();
      await canvas.press('Enter');
      await this.landmarkPanel().waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    }
  }

  private async ensureNearbyClipsVisibleIfNeeded(recordingName: string): Promise<void> {
    const panel = this.landmarkPanel();
    await this.waitForPointShotsSettled();
    if (await this.landmarkShotButton(recordingName).isVisible().catch(() => false)) return;
    const showNearby = panel.getByRole('button', { name: 'Show nearby clips', exact: true });
    if (await showNearby.isVisible().catch(() => false)) {
      await showNearby.click({ timeout: UI_WAIT_MS });
      await panel.locator('.atlas-landmark-nearby').waitFor({ state: 'visible', timeout: UI_WAIT_MS });
      await panel.getByText('Finding matching recordings…').waitFor({ state: 'hidden', timeout: UI_WAIT_MS }).catch(() => undefined);
    }
  }

  async assertPointPopoverContains(recordingName: string): Promise<void> {
    this.findClip(recordingName);
    await this.ensureNearbyClipsVisibleIfNeeded(recordingName);
    const shot = this.landmarkShotButton(recordingName);
    if (await shot.isVisible().catch(() => false)) return;
    await this.landmarkNearbyButton(recordingName).waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async openRecordingFromPointPopover(recordingName: string): Promise<void> {
    await this.assertPointPopoverContains(recordingName);
    await this.rememberExplorerContext();
    const shot = this.landmarkShotButton(recordingName);
    if (await shot.isVisible().catch(() => false)) {
      await shot.click({ timeout: UI_WAIT_MS });
    } else {
      await this.landmarkNearbyButton(recordingName).click({ timeout: UI_WAIT_MS });
    }
    this.selectedRecording = recordingName;
  }

  async assertPointMarkerAt(locationName: string): Promise<void> {
    const location = resolveLocation(locationName);
    await poll(`the point marker at ${locationName}`, async () => {
      const { page: center } = await this.pageXY(location);
      // The fill sits at the point; the light ring 8 px above and below stays clear of east-west paths.
      const [fill, north, south] = await this.probe([
        center,
        { x: center.x, y: center.y - 8 },
        { x: center.x, y: center.y + 8 },
      ], 0);
      return colorNear(fill, POINT_MARKER_FILL) && (colorNear(north, POINT_MARKER_RING) || colorNear(south, POINT_MARKER_RING));
    });
  }

  async focusPointSearchMatch(recordingName: string, badge: string): Promise<void> {
    await this.assertPointPopoverContains(recordingName);
    const button = badge === 'Camera view'
      ? this.landmarkShotButton(recordingName)
      : this.landmarkNearbyButton(recordingName);
    await button.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    await button.focus();
  }

  async assertArchiveGazePreview(locationName: string, visible: boolean): Promise<void> {
    const location = resolveLocation(locationName);
    await poll(`the Archive camera footprint preview to be ${visible ? 'visible' : 'cleared'}`, async () => {
      const { page: center } = await this.pageXY(location);
      // Sample 24 px south of the query pin: inside the footprint polygon, clear of the pin and north/south tracks.
      const [sample] = await this.probe([{ x: center.x, y: center.y + 24 }], 0);
      const hasConeFill = (sample[3] ?? 0) > 10 && colorNear(sample.slice(0, 3), POINT_MARKER_FILL, 60);
      return visible ? hasConeFill : !hasConeFill;
    });
  }

  async toggleArchiveMapButton(label: string): Promise<void> {
    await this.requirePage().locator('.archive-map-pane').getByRole('button', { name: label, exact: true }).click({ timeout: UI_WAIT_MS });
  }

  private async waitForPointShotsSettled(): Promise<void> {
    const panel = this.landmarkPanel();
    await panel.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    await panel.getByText('Finding matching shots…', { exact: true }).waitFor({ state: 'hidden', timeout: UI_WAIT_MS }).catch(() => undefined);
    await poll('the Landmark shot results to settle', async () => {
      return (await panel.locator('.atlas-landmark-list[aria-busy="true"]').count()) === 0;
    });
  }

  async openPointShotsTab(): Promise<void> {
    await this.waitForPointShotsSettled();
  }

  async sortPointShotsBy(optionLabel: string): Promise<void> {
    const panel = this.landmarkPanel();
    const mapped = optionLabel === 'Closest to center' ? 'Centered' : optionLabel;
    const btn = panel.getByRole('group', { name: 'Sort shots', exact: true }).getByRole('button', { name: mapped, exact: true });
    await btn.click({ timeout: UI_WAIT_MS });
    await poll(`shot sort '${mapped}' to be active`, async () => (await btn.getAttribute('aria-pressed')) === 'true');
    await this.waitForPointShotsSettled();
  }

  async assertPointShots(
    expected: ReadonlyArray<{ recording: string; startSec: number; endSec: number; centerPctApprox?: number; offline?: boolean }>,
    forbiddenRecordings: readonly string[] = [],
  ): Promise<void> {
    const panel = this.landmarkPanel();
    const cards = panel.locator('.atlas-landmark-list .atlas-landmark-card');
    let actual: Array<{
      recording: string;
      startSec: number;
      endSec: number;
      motion: string;
      metrics: string;
      offline: boolean;
      disabled: boolean;
    }> = [];
    try {
      await poll('the expected point shots in the Landmark panel', async () => {
        if ((await panel.locator('.atlas-landmark-list[aria-busy="true"]').count()) > 0) return false;
        actual = await cards.evaluateAll((buttons) =>
          buttons.map((button) => {
            const raw = button.getAttribute('data-point-result');
            const parsed: [string, number, number] = raw ? (JSON.parse(raw) as [string, number, number]) : ['', -1, -1];
            return {
              recording: button.querySelector('.atlas-landmark-filename')?.textContent?.trim() ?? '',
              startSec: Math.round(parsed[1]),
              endSec: Math.round(parsed[2]),
              motion: button.querySelector('.atlas-landmark-motion')?.textContent?.trim() ?? '',
              metrics: button.querySelector('.atlas-landmark-metrics')?.textContent?.trim() ?? '',
              offline: button.querySelector('.atlas-badge-offline')?.textContent?.trim() === 'Offline',
              disabled: button.getAttribute('aria-disabled') === 'true',
            };
          }),
        );
        if (actual.length !== expected.length) return false;
        if (actual.some((card) => forbiddenRecordings.includes(card.recording))) return false;
        return expected.every((row, index) => {
          const card = actual[index];
          if (card.recording !== row.recording) return false;
          if (Math.abs(card.startSec - row.startSec) > 1 || Math.abs(card.endSec - row.endSec) > 1) return false;
          if (!card.motion.includes('Smooth glide')) return false;
          if (row.centerPctApprox !== undefined) {
            const match = /(\d+(?:\.\d+)?)%\s*off-center/u.exec(card.metrics);
            if (!match || Math.abs(Number(match[1]) - row.centerPctApprox) > 5) return false;
          }
          if (row.offline !== undefined && (card.offline !== row.offline || card.disabled !== row.offline)) {
            return false;
          }
          return true;
        });
      });
    } catch (cause) {
      throw new Error(`expected shots ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`, { cause });
    }
  }

  async openShotFromPointTray(recordingName: string, startSec: number, endSec: number): Promise<void> {
    const panel = this.landmarkPanel();
    await this.waitForPointShotsSettled();
    await this.rememberExplorerContext();
    const cards = panel.locator('.atlas-landmark-list .atlas-landmark-card');
    const count = await cards.count();
    for (let i = 0; i < count; i++) {
      const card = cards.nth(i);
      const name = (await card.locator('.atlas-landmark-filename').textContent())?.trim();
      const raw = await card.getAttribute('data-point-result');
      const parsed = raw ? (JSON.parse(raw) as [string, number, number]) : null;
      if (
        name === recordingName &&
        parsed !== null &&
        Math.abs(Math.round(parsed[1]) - startSec) <= 1 &&
        Math.abs(Math.round(parsed[2]) - endSec) <= 1
      ) {
        await card.click({ timeout: UI_WAIT_MS });
        this.selectedRecording = recordingName;
        return;
      }
    }
    throw new Error(`could not find shot ${startSec}–${endSec}s for '${recordingName}' in the Landmark panel`);
  }

  async assertToggleButtonActive(name: string): Promise<void> {
    await this.requirePage()
      .getByRole('button', { name, exact: true })
      .and(this.requirePage().locator('[aria-pressed="true"]'))
      .waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  // ---- Player and layout ---------------------------------------------------

  async resizeWindow(width: number, height: number): Promise<void> {
    await this.requireApp().evaluate(({ BrowserWindow }, size) => {
      BrowserWindow.getAllWindows()[0].setSize(...size);
    }, [width, height] as [number, number]);
    await this.requirePage().waitForFunction(
      ([expectedWidth, expectedHeight]) => window.outerWidth === expectedWidth && window.outerHeight === expectedHeight,
      [width, height],
      { timeout: UI_WAIT_MS },
    );
  }

  async pressKey(key: string): Promise<void> {
    await this.requirePage().keyboard.press(key);
  }

  private async openMapLayout(): Promise<Locator> {
    const page = this.requirePage();
    await page.getByRole('menubar').getByRole('menuitem', { name: 'View', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Map layout', exact: true }).click();
    return page.getByRole('menu', { name: 'Map layout', exact: true });
  }

  async chooseMapLayout(mode: string): Promise<void> {
    const menu = await this.openMapLayout();
    await menu.getByRole('menuitemradio', { name: mode, exact: true }).click();
  }

  async assertReviewMapMode(mode: string): Promise<void> {
    const page = this.requirePage();
    const menu = await this.openMapLayout();
    try {
      const trigger = page.getByRole('menuitem', { name: 'Map layout', exact: true });
      if (!(await trigger.innerText()).includes(mode)) throw new Error('unexpected map layout summary');
      const checked = menu.getByRole('menuitemradio', { checked: true });
      await checked.and(menu.getByRole('menuitemradio', { name: mode, exact: true }))
        .waitFor({ state: 'visible', timeout: UI_WAIT_MS });
      if (await checked.count() !== 1) throw new Error('expected exactly one selected map mode');
    } finally {
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden', timeout: UI_WAIT_MS });
    }
  }

  async assertReviewMapHidden(): Promise<void> {
    const stage = this.requirePage().locator('.stage');
    await stage.locator('.pane-video video').waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    await stage.locator('.map-card').waitFor({ state: 'hidden', timeout: UI_WAIT_MS });
  }

  async assertReviewLayout(layout: 'split' | 'overlay'): Promise<void> {
    const stage = this.requirePage().locator('.stage');
    const recording = stage.locator('.pane-video');
    const map = stage.locator('.map-card');
    await poll(`the Review map to be ${layout === 'split' ? 'beside' : 'over'} the recording`, async () => {
      const [videoBox, mapBox] = await Promise.all([
        recording.boundingBox({ timeout: UI_WAIT_MS }),
        map.boundingBox({ timeout: UI_WAIT_MS }),
      ]);
      if (!videoBox || !mapBox) return false;
      const videoRight = videoBox.x + videoBox.width;
      if (layout === 'split') {
        return mapBox.x >= videoRight && mapBox.y >= videoBox.y - 1
          && mapBox.y + mapBox.height <= videoBox.y + videoBox.height + 60;
      }
      return mapBox.x > videoBox.x && mapBox.y > videoBox.y
        && mapBox.x + mapBox.width <= videoRight
        && mapBox.y + mapBox.height <= videoBox.y + videoBox.height;
    });
  }

  private async readPipBounds(): Promise<{ x: number; y: number; width: number; height: number }> {
    const map = this.requirePage().locator('.stage .map-card');
    return poll('the PiP map bounding box', async () => {
      const box = await map.boundingBox({ timeout: UI_WAIT_MS });
      return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
    });
  }

  private async dragPipHandle(locator: Locator, dx: number, dy: number): Promise<void> {
    const page = this.requirePage();
    this.pipBoundsBefore = await this.readPipBounds();
    const box = await locator.boundingBox({ timeout: UI_WAIT_MS });
    if (!box) throw new Error('PiP handle is missing a bounding box');
    const startX = box.x + box.width / 2;
    const startY = box.y + box.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + dx, startY + dy, { steps: 10 });
    await page.mouse.up();
  }

  async dragPipMoveHandle(dx: number, dy: number): Promise<void> {
    const handle = this.requirePage().locator('.stage').getByRole('group', { name: 'Move PiP map', exact: true });
    await this.dragPipHandle(handle, dx, dy);
  }

  async dragPipResizeHandle(handleName: string, dx: number, dy: number): Promise<void> {
    const handle = this.requirePage().locator('.stage').getByRole('group', { name: handleName, exact: true });
    await this.dragPipHandle(handle, dx, dy);
  }

  async assertPipMovedBy(dx: number, dy: number): Promise<void> {
    const before = this.pipBoundsBefore;
    if (!before) throw new Error('no PiP bounds were recorded before dragging');
    this.pipMovedBounds = await poll(`the PiP map to move by (${dx}, ${dy})`, async () => {
      const now = await this.readPipBounds();
      const moved = Math.abs((now.x - before.x) - dx) <= 2
        && Math.abs((now.y - before.y) - dy) <= 2
        && Math.abs(now.width - before.width) <= 1
        && Math.abs(now.height - before.height) <= 1;
      return moved ? now : null;
    });
  }

  async assertPipRemainsInMovedPosition(): Promise<void> {
    const expected = this.pipMovedBounds;
    if (!expected) throw new Error('no moved PiP bounds were recorded');
    await poll('the PiP map to remain in its moved position', async () => {
      const now = await this.readPipBounds();
      return Math.abs(now.x - expected.x) <= 1
        && Math.abs(now.y - expected.y) <= 1
        && Math.abs(now.width - expected.width) <= 1
        && Math.abs(now.height - expected.height) <= 1;
    });
  }

  async assertPipWidthChangedWithHeightUnchanged(deltaWidth: number): Promise<void> {
    const before = this.pipBoundsBefore;
    if (!before) throw new Error('no PiP bounds were recorded before resizing');
    await poll(`the PiP map width to change by ${deltaWidth} px`, async () => {
      const now = await this.readPipBounds();
      return Math.abs((now.width - before.width) - deltaWidth) <= 2
        && Math.abs(now.height - before.height) <= 1;
    });
  }

  async assertPipGrewInBothDirections(): Promise<void> {
    const before = this.pipBoundsBefore;
    if (!before) throw new Error('no PiP bounds were recorded before resizing');
    await poll('the PiP map to grow in both width and height', async () => {
      const now = await this.readPipBounds();
      return now.width > before.width + 10 && now.height > before.height + 10;
    });
  }

  async assertPipAtMinimumSizeInsideVideoPane(): Promise<void> {
    await this.assertReviewLayout('overlay');
    await poll('the PiP map to clamp at its minimum usable size', async () => {
      const now = await this.readPipBounds();
      return now.width >= 219 && now.width <= 222 && now.height >= 189 && now.height <= 192;
    });
  }

  async assertPipInsideVideoPane(): Promise<void> {
    await this.assertReviewLayout('overlay');
  }

  async assertReviewMapHasNoCredits(): Promise<void> {
    const mapCard = this.requirePage().locator('.stage .map-card');
    await mapCard.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    await poll('the Review map to contain no attribution links or credit text', async () => {
      const links = await mapCard.getByRole('link').count();
      const creditText = await mapCard
        .getByText(/Esri|OpenStreetMap|OpenTopoMap|Mapterhorn|EOxCloudless/i)
        .count();
      return links === 0 && creditText === 0;
    });
  }

  async assertPlaybackBarMapCredits(buttonName: string, creditName: string): Promise<void> {
    const transport = this.requirePage().locator('.explorer-player .transport');
    await transport.getByRole('button', { name: buttonName, exact: true }).waitFor({
      state: 'visible',
      timeout: UI_WAIT_MS,
    });
    await transport.getByRole('link', { name: creditName, exact: true }).waitFor({
      state: 'visible',
      timeout: UI_WAIT_MS,
    });
  }

  async assertMapCreditsPopover(title: string, layer: string, href: string): Promise<void> {
    const popover = this.requirePage().getByRole('region', { name: title, exact: true });
    await popover.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    await popover.getByText(layer, { exact: true }).waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    await poll(`the "${title}" popover to link to ${href}`, async () => {
      const links = popover.getByRole('link');
      const count = await links.count();
      for (let i = 0; i < count; i += 1) {
        const link = links.nth(i);
        if ((await link.isVisible()) && (await link.getAttribute('href')) === href) {
          return true;
        }
      }
      return false;
    });
  }

  async assertPopoverClosed(title: string): Promise<void> {
    await this.requirePage()
      .getByRole('region', { name: title, exact: true })
      .waitFor({ state: 'hidden', timeout: UI_WAIT_MS });
  }

  async assertButtonFocused(name: string): Promise<void> {
    const page = this.requirePage();
    await poll(`focus to return to "${name}"`, async () => page.evaluate((targetName) => {
      const active = document.activeElement;
      if (!active || active.tagName !== 'BUTTON') return false;
      const label = active.getAttribute('aria-label') ?? active.textContent?.trim();
      return label === targetName;
    }, name));
  }

  private playerHeader(): Locator {
    return this.requirePage().locator('header[aria-label="Player header"]');
  }

  async assertReviewHeader(title: string, date?: string): Promise<void> {
    const header = this.playerHeader();
    await header.waitFor({ state: 'visible', timeout: NAVIGATION_WAIT_MS });
    await header.getByText(title, { exact: true }).waitFor({
      state: 'visible',
      timeout: NAVIGATION_WAIT_MS,
    });
    if (date !== undefined) {
      await header.getByText(date, { exact: true }).waitFor({
        state: 'visible',
        timeout: NAVIGATION_WAIT_MS,
      });
    }
  }

  async assertPlayerOpen(recordingName: string): Promise<void> {
    const page = this.requirePage();
    this.findClip(recordingName);

    await page
      .locator('.stage .pane-video video, .stage .pane-video img.review-still-photo')
      .first()
      .waitFor({ state: 'visible', timeout: NAVIGATION_WAIT_MS });
    await this.playerHeader().waitFor({ state: 'visible', timeout: NAVIGATION_WAIT_MS });
    await poll(`the player header to name '${recordingName}'`, async () => {
      const header = this.playerHeader();
      const select = header.locator('select[aria-label="Select clip in flight"]');
      if (await select.isVisible().catch(() => false)) {
        const selectedText = await select.evaluate((el) => {
          const opt = (el as HTMLSelectElement).selectedOptions[0];
          return opt?.textContent ?? '';
        });
        return selectedText.includes(recordingName);
      }
      return header.getByText(recordingName, { exact: true }).isVisible().catch(() => false);
    }, NAVIGATION_WAIT_MS);
    await poll(`the player to load '${recordingName}'`, async () => {
      const source = await page.evaluate(async () => {
        const session = await window.dronepath?.getSession?.();
        return session?.video?.src ?? null;
      });
      return source !== null && source.includes(encodeURIComponent(recordingName));
    }, NAVIGATION_WAIT_MS);
  }

  async assertPlayerChrome(): Promise<void> {
    const page = this.requirePage();
    await page.locator('.explorer-player .map-card .map-card-map').waitFor({ state: 'visible', timeout: NAVIGATION_WAIT_MS });
    await page.locator('.explorer-player .transport').waitFor({ state: 'visible', timeout: NAVIGATION_WAIT_MS });
  }

  private mainPaneContent(content: MainPaneContent): Locator {
    const page = this.requirePage();
    return content === 'map' ? page.locator('.explorer-main .archive-map-pane') : page.locator('.explorer-main .explorer-player');
  }

  async assertMainPaneBesideSidepane(content: MainPaneContent): Promise<void> {
    const main = this.mainPaneContent(content);
    await main.waitFor({ state: 'visible', timeout: NAVIGATION_WAIT_MS });
    await this.sidepane().waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    await poll(`the ${content} to sit beside the flight sidepane`, async () => {
      const side = await this.sidepane().boundingBox();
      const pane = await main.boundingBox();
      return side !== null && pane !== null && side.width > 0 && pane.width > 0 && pane.x >= side.x + side.width - 1;
    });
  }

  async assertMainPaneFillsWidth(content: MainPaneContent): Promise<void> {
    const main = this.mainPaneContent(content);
    await main.waitFor({ state: 'visible', timeout: NAVIGATION_WAIT_MS });
    await this.sidepane().waitFor({ state: 'hidden', timeout: UI_WAIT_MS });
    const stage = this.requirePage().locator('.archive-stage');
    await poll(`the ${content} to fill the workspace width`, async () => {
      const pane = await main.boundingBox();
      const full = await stage.boundingBox();
      return pane !== null && full !== null && Math.abs(pane.x - full.x) <= 1 && Math.abs(pane.width - full.width) <= 2;
    });
  }

  async resizeToMinimum(): Promise<void> {
    const [width, height] = await this.requireApp().evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      const [width, height] = window.getMinimumSize();
      window.setContentSize(width, height);
      return [width, height];
    });
    await this.requirePage().waitForFunction(
      ([width, height]) => innerWidth === width && innerHeight === height,
      [width, height],
      { timeout: UI_WAIT_MS },
    );
  }

  async dismissReviewNotice(text: string): Promise<void> {
    const notice = this.requirePage().locator('.player-notices .notice').filter({ hasText: text });
    const dismiss = notice.getByRole('button', { name: 'Dismiss', exact: true });
    await dismiss.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    const { width, height } = await dismiss.evaluate(({ clientWidth, clientHeight }) => ({
      width: clientWidth,
      height: clientHeight,
    }));
    await dismiss.click({ position: { x: width - 5, y: height / 2 }, timeout: UI_WAIT_MS });
    await notice.waitFor({ state: 'hidden', timeout: UI_WAIT_MS });
  }

  async collapseSidepane(): Promise<void> {
    await this.requirePage().getByRole('button', { name: 'Collapse flights pane', exact: true }).click();
    await this.sidepane().waitFor({ state: 'hidden', timeout: UI_WAIT_MS });
  }

  async expandSidepane(): Promise<void> {
    await this.requirePage().getByRole('button', { name: 'Expand flights pane', exact: true }).click();
    await this.sidepane().waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async returnToAtlas(): Promise<void> {
    const page = this.requirePage();
    const backBtn = this.playerHeader().getByRole('button', { name: 'Back to Atlas', exact: true });
    if (await backBtn.isVisible().catch(() => false)) {
      await backBtn.click({ timeout: UI_WAIT_MS });
    } else {
      await page.locator('.desktop-mode-switcher').getByRole('tab', { name: 'Atlas', exact: true }).click({ timeout: UI_WAIT_MS });
    }
    await this.sidepane().waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    await this.mapCanvas().waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async switchMode(mode: 'Atlas' | 'Player' | 'Share & Connect'): Promise<void> {
    const page = this.requirePage();
    await page.locator('.desktop-mode-switcher').getByRole('tab', { name: mode, exact: true }).click({ timeout: UI_WAIT_MS });
  }

  private async chooseFlightAction(flightName: string, action: string): Promise<void> {
    // Row actions take clicks only while the pointer is over their row.
    await this.openClipButton(flightName).hover({ timeout: UI_WAIT_MS });
    await this.sidepane().getByRole('button', { name: `Actions for ${flightName}`, exact: true }).click({ timeout: UI_WAIT_MS });
    await this.sidepane().getByRole('menuitem', { name: action, exact: true }).click({ timeout: UI_WAIT_MS });
  }

  async renameFlight(recordingName: string, newName: string): Promise<void> {
    await this.chooseFlightAction(recordingName, 'Rename Flight');
    const input = this.sidepane().locator('.archive-flight-rename-form input');
    await input.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    await input.fill(newName);
    await input.press('Enter');
    await this.sidepane().locator('.archive-flight-title.is-custom-name', { hasText: newName }).waitFor({
      state: 'visible',
      timeout: UI_WAIT_MS,
    });
  }

  async choose(label: string): Promise<void> {
    const page = this.requirePage();
    if (label === 'Clear all') {
      const visibleClear = page.getByRole('button', { name: 'Clear all', exact: true }).locator('visible=true');
      if ((await visibleClear.count()) > 0) {
        await visibleClear.first().click({ timeout: UI_WAIT_MS });
        return;
      }
      const popover = await this.openFilterRail();
      await popover.getByRole('button', { name: 'Clear all', exact: true }).click({ timeout: UI_WAIT_MS });
      await this.closeFilterRail();
      return;
    }
    // An open modal owns the pointer, so its buttons win over same-named ones behind the scrim.
    const modals = page.locator('[role="dialog"][aria-modal="true"]').locator('visible=true');
    const scope = (await modals.count()) > 0 ? modals.last() : page;
    await scope.getByRole('button', { name: label, exact: true }).locator('visible=true').first().click({ timeout: UI_WAIT_MS });
  }

  async assertReviewTimestampNear(expectedSec: number, toleranceSec = 0.5): Promise<void> {
    const page = this.requirePage();
    await page.waitForFunction(
      ({ target, tolerance }: { target: number; tolerance: number }) => {
        const video = document.querySelector('video');
        return video !== null && video.readyState >= 1 && Math.abs(video.currentTime - target) <= tolerance;
      },
      { target: expectedSec, tolerance: toleranceSec },
      { timeout: SLOW_UI_WAIT_MS },
    );
  }

  async assertReviewPausedAt(expectedSec: number, toleranceSec = 0.5): Promise<void> {
    const page = this.requirePage();
    await page.waitForFunction(
      ({ target, tolerance }: { target: number; tolerance: number }) => {
        const video = document.querySelector('video');
        return video !== null && video.readyState >= 1 && video.paused && Math.abs(video.currentTime - target) <= tolerance;
      },
      { target: expectedSec, tolerance: toleranceSec },
      { timeout: SLOW_UI_WAIT_MS },
    );
    await page.getByRole('button', { name: 'Play', exact: true }).waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async assertReviewPausedBetween(startSec: number, endSec: number): Promise<void> {
    const page = this.requirePage();
    await page.waitForFunction(
      ({ start, end }: { start: number; end: number }) => {
        const video = document.querySelector('video');
        return video !== null && video.readyState >= 1 && video.paused && video.currentTime >= start - 0.5 && video.currentTime <= end + 0.5;
      },
      { start: startSec, end: endSec },
      { timeout: SLOW_UI_WAIT_MS },
    );
    await page.getByRole('button', { name: 'Play', exact: true }).waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async setReviewPlayhead(sec: number): Promise<void> {
    const slider = this.requirePage().getByRole('slider', { name: 'Playback position', exact: true });
    await slider.focus();
    await slider.press('Home');
    for (let frame = 0; frame < Math.round(sec * CLIP_FPS); frame++) await slider.press('ArrowRight');
    await this.assertReviewTimestampNear(sec, REVIEW_FRAME_TOLERANCE_SEC);
  }

  async startPlayback(): Promise<void> {
    const page = this.requirePage();
    await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: UI_WAIT_MS });
    await page.waitForFunction(() => {
      const video = document.querySelector('video');
      return video !== null && !video.paused && video.currentTime > 0.1;
    }, undefined, { timeout: UI_WAIT_MS });
  }

  async assertPlayingFrom(sec: number): Promise<void> {
    await this.requirePage().waitForFunction(
      ({ from, to }: { from: number; to: number }) => {
        const video = document.querySelector('video');
        return video !== null && !video.paused && video.currentTime >= from && video.currentTime <= to;
      },
      { from: sec - REVIEW_PLAYBACK_AIM_SEC, to: sec + 0.5 },
      { timeout: UI_WAIT_MS },
    );
  }

  // ---- Review map ----------------------------------------------------------

  private reviewMap(): Locator {
    return this.requirePage().locator('.explorer-player .map-card-map');
  }

  private async readReviewMapView(): Promise<ReviewMapView | null> {
    return this.reviewMap().evaluate((map) => {
      const marker = map.querySelector('.drone-icon')?.getBoundingClientRect();
      const scaleLine = map.querySelector('#scaleline')?.getBoundingClientRect();
      const [value, unit] = (map.querySelector('#scaletext')?.textContent ?? '').split(' ');
      const video = document.querySelector('video');
      if (!marker || !scaleLine || !video) return null;
      return {
        markerX: marker.x + marker.width / 2,
        markerY: marker.y + marker.height / 2,
        metersPerPx: (Number(value) * (unit === 'km' ? 1000 : 1)) / scaleLine.width,
        mediaTime: video.currentTime,
        playing: !video.paused,
      };
    });
  }

  /**
   * Where the Review map draws the open recording's route at each of `times`, in page
   * pixels: the drone marker's offset from the playhead position, at the zoom the scale
   * bar shows. Waits for a paused map to settle so the marker matches the playhead.
   */
  private async reviewRoutePoints(times: readonly number[]): Promise<ScreenPoint[]> {
    const clip = this.findClip(this.selectedRecording ?? '');
    let previous: ReviewMapView | null = null;
    const settled = await poll('the Review map to settle', async () => {
      const view = await this.readReviewMapView();
      const stable = view !== null && (view.playing || JSON.stringify(view) === JSON.stringify(previous));
      previous = view;
      return stable ? view : null;
    });
    const latC = bboxCenter(clip.bbox).lat;
    const zoom = Math.log2((156543.033928 * Math.cos((latC * Math.PI) / 180)) / settled.metersPerPx);
    const playhead = routePositionAt(clip.waypoints, Math.floor(settled.mediaTime * CLIP_FPS) / CLIP_FPS);
    const from = project(playhead.lon, playhead.lat, zoom);
    return times.map((tSec) => {
      const target = routePositionAt(clip.waypoints, tSec);
      const to = project(target.lon, target.lat, zoom);
      return { x: settled.markerX + to.x - from.x, y: settled.markerY + to.y - from.y };
    });
  }

  async hoverReviewRoute(tSec: number): Promise<void> {
    const [point] = await this.reviewRoutePoints([tSec]);
    await this.requirePage().mouse.move(point.x, point.y);
  }

  async clickReviewRoute(tSec: number, alsoAtSec?: number): Promise<void> {
    const [point, other] = await this.reviewRoutePoints(alsoAtSec === undefined ? [tSec] : [tSec, alsoAtSec]);
    if (other !== undefined) {
      const apart = Math.hypot(other.x - point.x, other.y - point.y);
      if (apart > 2) throw new Error(`the route does not cross itself: the points are ${apart.toFixed(1)}px apart`);
    }
    await this.requirePage().mouse.click(point.x, point.y);
  }

  async dragAcrossReviewRoute(tSec: number): Promise<void> {
    const page = this.requirePage();
    const [point] = await this.reviewRoutePoints([tSec]);
    await page.mouse.move(point.x - REVIEW_DRAG_PX, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x, point.y, { steps: 8 });
    await page.mouse.up();
  }

  async assertReviewMapLabel(text: string): Promise<void> {
    await this.reviewMap().locator('.track-pick-time').filter({ hasText: new RegExp(`^${escapeRegExp(text)}$`) }).waitFor({
      state: 'visible',
      timeout: UI_WAIT_MS,
    });
  }

  async toggleReviewCameraView(name: string): Promise<void> {
    await this.requirePage()
      .locator('.explorer-player')
      .getByRole('button', { name, exact: true })
      .click({ timeout: UI_WAIT_MS });
  }

  private async readReviewCameraInk(): Promise<{ count: number; x: number; y: number } | null> {
    return this.reviewMap().evaluate((map) => {
      const canvas = map.querySelector<HTMLCanvasElement>('.leaflet-overlay-pane canvas');
      const marker = map.querySelector('.drone-icon')?.getBoundingClientRect();
      if (!canvas || !marker || canvas.width === 0 || canvas.height === 0) return null;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
      const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
      const markerCx = (marker.x + marker.width / 2 - rect.x) * scaleX;
      const markerCy = (marker.y + marker.height / 2 - rect.y) * scaleY;
      let count = 0;
      let sumX = 0;
      let sumY = 0;
      for (let y = 0; y < height; y += 2) {
        for (let x = 0; x < width; x += 2) {
          const i = (y * width + x) * 4;
          const a = data[i + 3];
          if (a < 15) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          if (Math.abs(r - 0x7f) <= 45 && Math.abs(g - 0xa3) <= 45 && Math.abs(b - 0xc4) <= 45) {
            count += 1;
            sumX += x - markerCx;
            sumY += y - markerCy;
          }
        }
      }
      return count > 0 ? { count, x: sumX / count, y: sumY / count } : { count: 0, x: 0, y: 0 };
    });
  }

  async assertReviewCameraFootprintVisible(): Promise<void> {
    const ink = await poll('the Review camera view footprint', async () => {
      const current = await this.readReviewCameraInk();
      return current && current.count >= 40 ? current : null;
    });
    this.reviewCameraCentroidBefore = { x: ink.x, y: ink.y };
    const controls = this.requirePage().getByRole('group', { name: 'Map controls' });
    await controls.getByRole('button', { name: 'Camera view', pressed: true })
      .waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    await this.requirePage().getByText('Estimated camera view', { exact: true })
      .waitFor({ state: 'hidden', timeout: UI_WAIT_MS });
  }

  async assertReviewCameraFootprintUpdated(): Promise<void> {
    const before = this.reviewCameraCentroidBefore;
    if (!before) throw new Error('no previous Review camera view footprint was recorded');
    const after = await poll('the Review camera view footprint to update', async () => {
      const current = await this.readReviewCameraInk();
      if (!current || current.count < 40) return null;
      return Math.hypot(current.x - before.x, current.y - before.y) >= 25 ? current : null;
    });
    this.reviewCameraCentroidBefore = { x: after.x, y: after.y };
  }

  async assertReviewCameraFootprintCleared(): Promise<void> {
    await poll('the Review camera view footprint to clear', async () => {
      const current = await this.readReviewCameraInk();
      return current !== null && current.count === 0;
    });
  }

  async assertReviewCameraStatus(text: string): Promise<void> {
    await this.requirePage()
      .locator('.explorer-player')
      .getByRole('status')
      .filter({ hasText: new RegExp(`^${escapeRegExp(text)}$`) })
      .waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async assertReviewReferencePinVisible(): Promise<void> {
    await poll('the Review searched-point reference pin', async () => {
      const current = await this.readReviewCameraInk();
      return current !== null && current.count >= 4;
    });
  }

  private reviewTimeline(): Locator {
    return this.requirePage().getByRole('region', { name: 'Timeline', exact: true });
  }

  async assertReviewLane(label: string, shown: boolean): Promise<void> {
    const lane = this.reviewTimeline()
      .locator('.timeline-lane:not([data-metric="sharpness-opt-in"]) .timeline-lane-label')
      .filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) });
    await lane.waitFor({ state: shown ? 'visible' : 'hidden', timeout: UI_WAIT_MS });
  }

  async assertReviewTimelineHighlightRange(startSec: number, endSec: number): Promise<void> {
    const timeline = this.reviewTimeline();
    const highlight = timeline.locator('.timeline-range-highlight[data-highlighted="true"]');
    await highlight.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    const startLabel = timelineLabel(startSec);
    const endLabel = timelineLabel(endSec);
    await poll(`the Review timeline to highlight ${startLabel}–${endLabel}`, async () => {
      return timeline.evaluate((section, { startTick, endTick }) => {
        const band = section.querySelector<HTMLElement>('.timeline-range-highlight[data-highlighted="true"]');
        if (!band) return false;
        const leftPct = Number.parseFloat(band.style.left);
        const widthPct = Number.parseFloat(band.style.width);
        if (!(widthPct > 0)) return false;
        const ticks = [...section.querySelectorAll<HTMLElement>('.ruler-tick')];
        const first = ticks.find((tick) => tick.textContent?.trim() === startTick);
        const last = ticks.find((tick) => tick.textContent?.trim() === endTick);
        if (!first || !last) return true;
        const firstPct = Number.parseFloat(first.style.left);
        const lastPct = Number.parseFloat(last.style.left);
        return Math.abs(leftPct - firstPct) <= 2 && Math.abs(leftPct + widthPct - lastPct) <= 2;
      }, { startTick: startLabel, endTick: endLabel });
    });
  }

  async assertReviewTimelineShowsSmoothGlideAndCenterDistance(rangeText: string): Promise<void> {
    await this.assertReviewLane('Shot segments', true);
    await this.assertReviewLane('Distance from frame center', true);
    const timeline = this.reviewTimeline();
    const centerLane = timeline.getByRole('group', { name: 'Distance from frame center', exact: true });
    await centerLane.focus();
    const tooltip = timeline.getByRole('tooltip');
    await tooltip.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    const terms = await tooltip.evaluate((element) =>
      Object.fromEntries([...element.querySelectorAll('dt')].map((dt) => [
        dt.textContent?.trim() ?? '',
        dt.nextElementSibling?.textContent?.trim() ?? '',
      ])),
    );
    if (terms['Shot segments'] !== 'Smooth glide') {
      throw new Error(`expected Shot segments 'Smooth glide', got ${JSON.stringify(terms['Shot segments'])}`);
    }
    if (terms['Range'] !== rangeText) {
      throw new Error(`expected Range '${rangeText}', got ${JSON.stringify(terms['Range'])}`);
    }
    const distance = terms['Distance from frame center'] ?? '';
    if (!/^\d+(?:\.\d+)?% \(x -?\d+\.\d{2}, y -?\d+\.\d{2}\)$/u.test(distance)) {
      throw new Error(`expected estimated Distance from frame center reading, got ${JSON.stringify(distance)}`);
    }
  }

  async hoverReviewTimeline(timeSec: number): Promise<void> {
    const page = this.requirePage();
    const endSec = await page.evaluate(async () => {
      const session = await window.dronepath!.getSession();
      return session ? (session.video.frames - 1) / session.video.fps : 0;
    });
    const track = this.reviewTimeline().locator('.track');
    const box = await track.boundingBox();
    if (!box || !(endSec > 0) || timeSec < 0 || timeSec > endSec) {
      throw new Error(`cannot hover the Review timeline at ${timeSec} seconds`);
    }
    await track.hover({ position: { x: box.width * timeSec / endSec, y: box.height / 2 }, timeout: UI_WAIT_MS });
  }

  async assertReviewTooltip(values: readonly { item: string; value: string }[]): Promise<void> {
    const tooltip = this.reviewTimeline().getByRole('tooltip');
    await tooltip.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    const actual = await tooltip.evaluate((element) => ({
      time: element.querySelector('strong')?.textContent,
      ...Object.fromEntries([...element.querySelectorAll('dt')].map((term) => [
        term.textContent, term.nextElementSibling?.textContent,
      ])),
    })) as Record<string, string | undefined>;
    for (const { item, value } of values) {
      if (actual[item] !== value) {
        throw new Error(`expected Review tooltip ${item} to be ${JSON.stringify(value)}, got ${JSON.stringify(actual[item])}`);
      }
    }
  }

  private reviewTimelineBaseline: {
    track: { top: number; height: number };
    lanes: readonly { label: string; top: number; height: number }[];
  } | null = null;

  private async readReviewTimelineGeometry(): Promise<{
    track: { top: number; height: number };
    lanes: readonly { label: string; top: number; height: number }[];
    loadedThumbs: number;
    cellCount: number;
  }> {
    return this.reviewTimeline().evaluate((section) => {
      const track = section.querySelector('.track');
      const trackRect = track?.getBoundingClientRect();
      const lanes = [...section.querySelectorAll('.timeline-lane')].map((lane) => {
        const rect = lane.getBoundingClientRect();
        return {
          label: lane.querySelector('.timeline-lane-label')?.textContent?.trim() ?? '',
          top: Math.round(rect.top * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        };
      });
      const cells = [...section.querySelectorAll('.film-cell')];
      const loadedThumbs = cells.filter((cell) => {
        const img = cell.querySelector('img');
        return img !== null && img.getBoundingClientRect().width > 0;
      }).length;
      return {
        track: {
          top: trackRect ? Math.round(trackRect.top * 10) / 10 : 0,
          height: trackRect ? Math.round(trackRect.height * 10) / 10 : 0,
        },
        lanes,
        loadedThumbs,
        cellCount: cells.length,
      };
    });
  }

  async zoomInReviewTimeline(times: number): Promise<void> {
    const timeline = this.reviewTimeline();
    await timeline.locator('.timeline-lane').first().waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    const baseline = await this.readReviewTimelineGeometry();
    this.reviewTimelineBaseline = { track: baseline.track, lanes: baseline.lanes };
    const zoomIn = timeline.getByRole('button', { name: 'Zoom in', exact: true });
    for (let i = 0; i < times; i += 1) {
      await zoomIn.click({ timeout: UI_WAIT_MS });
    }
    await poll('zoomed filmstrip thumbnails to load', async () => {
      const current = await this.readReviewTimelineGeometry();
      return current.cellCount > 0 && current.loadedThumbs === current.cellCount;
    }, UI_WAIT_MS);
  }

  async assertReviewTimelineGeometryUnchanged(): Promise<void> {
    const baseline = this.reviewTimelineBaseline;
    if (!baseline) {
      throw new Error('no Review timeline geometry baseline was recorded before zooming');
    }
    const current = await this.readReviewTimelineGeometry();
    if (baseline.track.height <= 0 || current.track.height !== baseline.track.height || current.track.top !== baseline.track.top) {
      throw new Error(
        `expected filmstrip track to stay at top=${baseline.track.top}, height=${baseline.track.height}; got top=${current.track.top}, height=${current.track.height}`,
      );
    }
    if (current.lanes.length !== baseline.lanes.length) {
      throw new Error(`expected ${baseline.lanes.length} timeline lanes, got ${current.lanes.length}`);
    }
    for (let i = 0; i < baseline.lanes.length; i += 1) {
      const before = baseline.lanes[i];
      const after = current.lanes[i];
      if (after.top !== before.top || after.height !== before.height) {
        throw new Error(
          `expected lane "${before.label}" to stay at top=${before.top}, height=${before.height}; got top=${after.top}, height=${after.height}`,
        );
      }
    }
    if (current.cellCount === 0 || current.loadedThumbs !== current.cellCount) {
      throw new Error(`expected all ${current.cellCount} filmstrip thumbnails to load when zoomed, got ${current.loadedThumbs}`);
    }
  }

  async clickReviewShot(label: string): Promise<void> {
    const band = this.reviewTimeline().getByRole('button', { name: new RegExp(`^Seek to ${escapeRegExp(label)} at `) });
    await band.click({ timeout: UI_WAIT_MS });
  }

  // ---- Flight sidepane -----------------------------------------------------

  private async listedFlightNames(): Promise<string[]> {
    return this.sidepane().locator('.archive-flight .archive-flight-title').evaluateAll((titles) =>
      titles.map((title) => (title.textContent ?? '').trim()));
  }

  async assertListed(recordings: readonly string[], exclusive: boolean): Promise<void> {
    const expected = [...recordings].sort();
    let listed: string[] = [];
    try {
      await poll('the flight sidepane list', async () => {
        listed = (await this.listedFlightNames()).sort();
        return exclusive
          ? JSON.stringify(listed) === JSON.stringify(expected)
          : expected.every((name) => listed.includes(name));
      });
    } catch (cause) {
      throw new Error(`expected flights ${JSON.stringify(expected)}, listed ${JSON.stringify(listed)}`, { cause });
    }
  }

  async assertSidepaneShows(text: string): Promise<void> {
    await this.sidepane().getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: SLOW_UI_WAIT_MS });
  }

  async assertLibrarySummary(text: string): Promise<void> {
    await this.requirePage()
      .locator('.desktop-folders-trigger-summary')
      .filter({ hasText: text })
      .waitFor({ state: 'visible', timeout: SLOW_UI_WAIT_MS });
  }

  async assertSidepaneOffers(labels: readonly string[]): Promise<void> {
    for (const label of labels) {
      await this.sidepane().getByRole('button', { name: label, exact: true }).waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    }
  }

  private openClipButton(recordingName: string): Locator {
    return this.sidepane().getByRole('button', { name: `Open ${recordingName} in Review`, exact: true });
  }

  private sidepaneScroller(): Locator {
    return this.sidepane().locator('.archive-list-scroll');
  }

  async openRecordingFromSidepane(recordingName: string): Promise<void> {
    if (!(await this.mainPaneContent('player').isVisible().catch(() => false))) {
      await this.rememberExplorerContext();
      this.sidepaneScrollBefore = await this.sidepaneScroller().evaluate((el) => el.scrollTop);
    }
    await this.openClipButton(recordingName).click({ timeout: UI_WAIT_MS });
    this.selectedRecording = recordingName;
    await this.assertPlayerOpen(recordingName);
  }

  private async isWithinSidepaneViewport(target: Locator): Promise<boolean> {
    const box = await target.boundingBox();
    const scroller = await this.sidepaneScroller().boundingBox();
    return box !== null && scroller !== null && box.y >= scroller.y && box.y + box.height <= scroller.y + scroller.height;
  }

  async scrollSidepaneUntilVisible(recordings: readonly string[]): Promise<void> {
    await this.closeFilterRail();
    const cards = recordings.map((name) => this.sidepane().locator('.archive-flight').filter({
      has: this.requirePage().locator('.archive-flight-title', { hasText: new RegExp(`^${escapeRegExp(name)}$`) }),
    }));
    const scroller = this.sidepaneScroller();
    await poll(`${recordings.join(' and ')} in the flight sidepane`, async () => {
      for (const card of cards) {
        if (!(await this.isWithinSidepaneViewport(card))) {
          const box = await card.boundingBox();
          const view = await scroller.boundingBox();
          if (!box || !view) return false;
          await this.requirePage().mouse.move(view.x + view.width / 2, view.y + view.height / 2);
          await this.requirePage().mouse.wheel(0, box.y < view.y ? -120 : 120);
          await this.requirePage().waitForTimeout(SCROLL_SETTLE_MS);
          return false;
        }
      }
      return true;
    }, NAVIGATION_WAIT_MS, 50);
    const scrollTop = await scroller.evaluate((el) => el.scrollTop);
    if (scrollTop === 0) throw new Error('the flight sidepane did not need scrolling; the fixture is too short');
  }

  async assertSidepaneScrollKept(): Promise<void> {
    const before = this.sidepaneScrollBefore;
    if (before === null) throw new Error('no flight sidepane scroll position was recorded');
    const now = await this.sidepaneScroller().evaluate((el) => el.scrollTop);
    if (Math.abs(now - before) > 1) throw new Error(`expected sidepane scroll ${before}, got ${now}`);
  }

  async setArchiveGrouping(label: string): Promise<void> {
    const select = this.sidepane().getByRole('combobox', { name: 'Group flights', exact: true });
    await select.selectOption({ label });
  }

  async assertNoDateGroupHeadings(): Promise<void> {
    await poll('no date group headings in the flight sidepane', async () => {
      return (await this.sidepane().locator('.archive-date-heading').count()) === 0;
    });
  }

  // ---- Search and filters --------------------------------------------------

  private searchBox(): Locator {
    return this.sidepane().getByRole('combobox', { name: 'Search flights, tags, dates…', exact: true });
  }

  async openTagEditor(recording: string): Promise<void> {
    await this.chooseFlightAction(recording, 'Edit Tags');
  }

  async addRecordingTag(tag: string): Promise<void> {
    const input = this.sidepane().getByRole('combobox', { name: 'Add a tag', exact: true });
    await input.fill(tag);
    await input.press('Enter');
    await this.sidepane().getByRole('button', { name: `Filter by tag: ${tag}`, exact: true }).waitFor();
  }

  async removeRecordingTag(tag: string): Promise<void> {
    await this.sidepane().getByRole('button', { name: `Remove tag: ${tag}`, exact: true }).click();
  }

  async expectTagChip(tag: string, visible: boolean): Promise<void> {
    await this.sidepane().getByRole('button', { name: `Filter by tag: ${tag}`, exact: true })
      .waitFor({ state: visible ? 'visible' : 'hidden', timeout: UI_WAIT_MS });
  }

  async filterByTagChip(tag: string): Promise<void> {
    // Dismiss open search suggestions if they overlay the first flight card under the compact header.
    const suggestions = this.sidepane().getByRole('listbox', { name: 'Suggested tags', exact: true });
    if (await suggestions.isVisible().catch(() => false)) {
      await this.searchBox().press('Escape');
      await suggestions.waitFor({ state: 'hidden', timeout: UI_WAIT_MS });
    }
    await this.sidepane().getByRole('button', { name: `Filter by tag: ${tag}`, exact: true }).first().click();
    await this.sidepane().getByRole('button', { name: `Clear tag filter: ${tag}`, exact: true }).waitFor();
  }

  async searchFilenames(query: string): Promise<void> {
    await this.searchBox().fill(query);
  }

  async pickSearchTag(tag: string): Promise<void> {
    const list = this.sidepane().getByRole('listbox', { name: 'Suggested tags', exact: true });
    await list.getByRole('option').getByText(tag, { exact: true }).click();
    await this.sidepane().getByRole('button', { name: `Clear tag filter: ${tag}`, exact: true }).waitFor();
    await this.assertFilenameSearch('');
  }

  async assertFilenameSearch(query: string): Promise<void> {
    const value = await this.searchBox().inputValue();
    if (value !== query) throw new Error(`expected filename search '${query}', got '${value}'`);
  }

  private async openFilterRail(): Promise<Locator> {
    const rail = this.sidepane().getByRole('dialog', { name: 'Filter flights', exact: true });
    if (!(await rail.isVisible().catch(() => false))) {
      await this.sidepane().locator('.atlas-filter-btn').click();
      await rail.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    }
    return rail;
  }

  private async closeFilterRail(): Promise<void> {
    const rail = this.sidepane().getByRole('dialog', { name: 'Filter flights', exact: true });
    if (await rail.isVisible().catch(() => false)) {
      await this.sidepane().locator('.atlas-filter-btn').click();
      await rail.waitFor({ state: 'hidden', timeout: UI_WAIT_MS });
    }
  }

  /** Filter popover fields wrap or pair with their control. */
  private async filterField(label: string): Promise<Locator> {
    const rail = await this.openFilterRail();
    const caption = this.requirePage().locator('span', { hasText: new RegExp(`^${escapeRegExp(label)}$`) });
    return rail.locator('label').filter({ has: caption }).locator('input, select').first();
  }

  async setGpsFilter(option: string): Promise<void> {
    await (await this.filterField('GPS')).selectOption({ label: option });
    await this.closeFilterRail();
  }

  async assertGpsFilter(option: string): Promise<void> {
    const selected = await (await this.filterField('GPS')).evaluate((el) =>
      (el as HTMLSelectElement).selectedOptions[0]?.textContent ?? '');
    await this.closeFilterRail();
    if (selected !== option) throw new Error(`expected GPS filter '${option}', got '${selected}'`);
  }

  async setDateRange(from: string, to: string): Promise<void> {
    await (await this.filterField('From')).fill(from);
    await (await this.filterField('To')).fill(to);
    await this.closeFilterRail();
  }

  async assertSearchAndDatesEmpty(): Promise<void> {
    await this.assertFilenameSearch('');
    for (const label of ['From', 'To']) {
      const value = await (await this.filterField(label)).inputValue();
      if (value !== '') {
        await this.closeFilterRail();
        throw new Error(`expected an empty '${label}' date, got '${value}'`);
      }
    }
    await this.closeFilterRail();
  }

  async enterFilterText(label: string, value: string): Promise<void> {
    await (await this.filterField(label)).fill(value);
    await this.closeFilterRail();
  }

  async setFilterToggle(label: string, on: boolean): Promise<void> {
    if (label === 'Only in current map view' || label === 'Sync with map') {
      const showAll = this.sidepane().getByRole('button', { name: 'Show all', exact: true });
      const mapOnly = this.sidepane().getByRole('button', { name: 'Map only', exact: true });
      const active = await showAll.isVisible().catch(() => false);
      if (active !== on) {
        await (active ? showAll : mapOnly).click({ timeout: UI_WAIT_MS });
      }
      return;
    }
    await (await this.filterField(label)).setChecked(on);
  }

  async assertFilterToggle(label: string, on: boolean): Promise<void> {
    if (label === 'Only in current map view' || label === 'Sync with map') {
      const showAll = this.sidepane().getByRole('button', { name: 'Show all', exact: true });
      const active = await showAll.isVisible().catch(() => false);
      if (active !== on) throw new Error(`expected '${label}' to be ${on ? 'on' : 'off'}`);
      return;
    }
    const checked = await (await this.filterField(label)).isChecked();
    if (checked !== on) throw new Error(`expected '${label}' to be ${on ? 'on' : 'off'}`);
  }

  // ---- Menus and native dialogs -------------------------------------------

  async chooseFromMenu(menu: string, item: string): Promise<void> {
    const page = this.requirePage();
    await page.getByRole('menubar').getByRole('menuitem', { name: menu, exact: true }).click();
    const dropdown = page.getByRole('menu', { name: menu, exact: true });
    const options = { name: item, exact: true };
    await dropdown.getByRole('menuitem', options).or(dropdown.getByRole('menuitemradio', options)).click();
  }

  async openFileUsingMenu(fileName: string, menuPath: string): Promise<void> {
    const [menu, item] = menuPath.split('→').map((part) => part.trim());
    if (!menu || !item) throw new Error(`expected a menu path like "File → Open…", got '${menuPath}'`);
    await this.openRecordingFile(fileName, () => this.chooseFromMenu(menu, item));
  }

  async openFileUsingShortcut(fileName: string): Promise<void> {
    await this.openRecordingFile(fileName, () => this.requirePage().keyboard.press('Control+o'));
  }

  async tryOpeningUnreadableFile(fileName: string): Promise<void> {
    const filePath = path.join(this.requireWorkspace().rootDir, path.basename(fileName));
    fs.writeFileSync(filePath, 'not an MP4 recording', { flag: 'wx' });
    await answerNativeDialog(this.requireApp(), 'open', filePath);
    await this.chooseFromMenu('File', 'Open…');
    await this.waitForDialogAnswersUsed('open');
  }

  private async openRecordingFile(fileName: string, openDialog: () => Promise<void>): Promise<void> {
    const clip = this.findClip(fileName);
    await this.rememberExplorerContext();
    await answerNativeDialog(this.requireApp(), 'open', clip.filePath);
    await openDialog();
    this.selectedRecording = fileName;
    await this.assertPlayerOpen(fileName);
  }

  private async waitForDialogAnswersUsed(kind: 'open' | 'save'): Promise<void> {
    const app = this.requireApp();
    await poll(`the ${kind} dialog to be used`, async () => (await unusedDialogAnswers(app, kind)) === 0);
  }

  // ---- Watched folders -----------------------------------------------------

  async addWatchedFolder(buttonLabel: string, folderName: string): Promise<void> {
    const workspace = this.requireWorkspace();
    const dir = workspace.folderDir(folderName);
    await answerNativeDialog(this.requireApp(), 'open', dir);
    await this.sidepane().getByRole('button', { name: buttonLabel, exact: true }).click();
    await this.waitForDialogAnswersUsed('open');
    workspace.watch(folderName);
    workspace.markIndexed();
    await this.waitForRecordingCount(workspace.indexedClips.length);
    await this.waitForScanIdle();
  }

  private async openFoldersPopover(): Promise<Locator> {
    const page = this.requirePage();
    const popover = page.getByRole('dialog', { name: 'Watched Folders', exact: true });
    if (!(await popover.isVisible().catch(() => false))) {
      await page.locator('.desktop-folders-trigger').click({ timeout: UI_WAIT_MS });
      await popover.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    }
    return popover;
  }

  private async closeFoldersPopover(): Promise<void> {
    const page = this.requirePage();
    const popover = page.getByRole('dialog', { name: 'Watched Folders', exact: true });
    if (await popover.isVisible().catch(() => false)) {
      await page.keyboard.press('Escape');
      await popover.waitFor({ state: 'hidden', timeout: UI_WAIT_MS });
    }
  }

  async rescan(): Promise<void> {
    const workspace = this.requireWorkspace();
    const popover = await this.openFoldersPopover();
    await popover.getByRole('button', { name: 'Rescan All', exact: true }).click({ timeout: UI_WAIT_MS });
    await this.closeFoldersPopover();
    workspace.markIndexed();
    await this.waitForRecordingCount(workspace.indexedClips.length);
    await this.waitForScanIdle();
  }

  async removeWatchedFolder(folderName: string): Promise<void> {
    const popover = await this.openFoldersPopover();
    await popover.getByRole('button', { name: `Remove ${folderName}`, exact: true }).click();
    await popover.getByRole('button', { name: `Remove ${folderName}`, exact: true }).waitFor({ state: 'detached', timeout: UI_WAIT_MS });
    await this.closeFoldersPopover();
    const workspace = this.requireWorkspace();
    workspace.unwatch(folderName);
    await this.waitForRecordingCount(workspace.indexedClips.length);
  }

  async assertWatchedFolders(folderNames: readonly string[], exclusive: boolean): Promise<void> {
    const workspace = this.requireWorkspace();
    const expected = folderNames.map((name) => workspace.folderDir(name)).sort();
    const { roots } = await this.librarySnapshot();
    const ok = exclusive
      ? JSON.stringify(roots) === JSON.stringify(expected)
      : expected.every((dir) => roots.includes(dir));
    if (!ok) throw new Error(`expected watched folders ${JSON.stringify(expected)}, got ${JSON.stringify(roots)}`);
  }

  async assertArchiveErrorNoticeWithReset(): Promise<void> {
    const notice = this.sidepane().getByRole('alert');
    await notice.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    const text = (await notice.textContent()) ?? '';
    if (!/Saved recording tags/i.test(text)) {
      throw new Error(`expected archive error notice to warn about saved tags, got ${JSON.stringify(text)}`);
    }
    await notice.getByRole('button', { name: 'Reset and rebuild index', exact: true }).waitFor({
      state: 'visible',
      timeout: UI_WAIT_MS,
    });
  }

  async resetArchiveIndex(): Promise<void> {
    const workspace = this.requireWorkspace();
    await this.sidepane()
      .getByRole('alert')
      .getByRole('button', { name: 'Reset and rebuild index', exact: true })
      .click();
    workspace.markIndexed();
    await this.waitForRecordingCount(workspace.indexedClips.length);
    await this.waitForScanIdle();
  }

  async assertArchiveErrorNoticeCleared(): Promise<void> {
    await this.sidepane().getByRole('alert').waitFor({ state: 'hidden', timeout: UI_WAIT_MS });
  }

  // ---- Exports -------------------------------------------------------------

  async chooseExportMenuItem(label: string): Promise<void> {
    await this.rememberExplorerContext();
    // Clicking a path also opens the point-search popover, which covers the selection readout.
    const popover = this.requirePage().getByRole('region', { name: 'Recordings at selected point' });
    if (await popover.isVisible().catch(() => false)) {
      await popover.getByRole('button', { name: 'Close', exact: true }).click();
      await popover.waitFor({ state: 'hidden', timeout: UI_WAIT_MS });
    }
    const map = this.requirePage().locator('.archive-map-container');
    await map.getByRole('button', { name: 'Export', exact: true }).click({ timeout: UI_WAIT_MS });
    await map
      .getByRole('menu', { name: 'Export', exact: true })
      .getByRole('menuitem', { name: label, exact: true })
      .click({ timeout: UI_WAIT_MS });
  }

  async chooseSidepaneAction(label: string): Promise<void> {
    await this.rememberExplorerContext();
    await this.sidepane().locator('.archive-clips-summary').getByRole('button', { name: label, exact: true }).click({
      timeout: UI_WAIT_MS,
    });
  }

  async assertSidepaneActionUnavailable(label: string, reason: string): Promise<void> {
    const button = this.sidepane().locator('.archive-clips-summary').getByRole('button', { name: label, exact: true });
    await poll(`"${label}" to be unavailable because "${reason}"`, async () =>
      (await button.getAttribute('aria-disabled')) === 'true' && (await button.getAttribute('title')) === reason);
  }

  private dialog(title: string): Locator {
    return this.requirePage().getByRole('dialog', { name: title, exact: true });
  }

  async assertDialogShows(title: string, text: string): Promise<void> {
    await this.dialog(title).getByText(text).first().waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async assertMapVideoPreview(recordingName: string): Promise<void> {
    const dialog = this.dialog('Export map video');
    await dialog.locator('.export-preview .scene-host').waitFor({ state: 'visible', timeout: SLOW_UI_WAIT_MS });
    await dialog.locator('.export-preview-target').filter({ hasText: new RegExp(`^${escapeRegExp(recordingName)}$`) }).waitFor({
      timeout: SLOW_UI_WAIT_MS,
    });
  }

  async assertMapStudioOpen(): Promise<void> {
    const rail = this.playerRail();
    await rail.waitFor({ state: 'visible', timeout: SLOW_UI_WAIT_MS });
    const tab = rail.getByRole('tab', { name: 'Studio', exact: true });
    await tab.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    await poll('Studio tab to be active', async () => (await tab.getAttribute('aria-selected')) === 'true');
    await this.playerInspector().waitFor({ state: 'visible', timeout: SLOW_UI_WAIT_MS });
  }

  async renderMapVideoInMapStudio(): Promise<void> {
    const inspector = this.playerInspector();
    await this.assertMapStudioOpen();
    await answerNativeDialog(this.requireApp(), 'open', this.requireWorkspace().exportsDir);
    await inspector.getByRole('button', { name: 'Choose…', exact: true }).click({ timeout: UI_WAIT_MS });
    await this.waitForDialogAnswersUsed('open');
    const renderBtn = inspector.getByRole('button', { name: 'Render Map Video', exact: true });
    await renderBtn.click({ timeout: UI_WAIT_MS });
    const queue = inspector.locator('section[aria-label="Render Queue"]');
    await queue.waitFor({ state: 'visible', timeout: SLOW_UI_WAIT_MS });
    await queue.getByRole('heading', { name: '1 of 1 rendered', exact: true }).waitFor({
      state: 'visible',
      timeout: EXPORT_WAIT_MS,
    });
  }

  private shareWorkspace(): Locator {
    return this.requirePage().locator('section[aria-label="Share & Connect"]');
  }

  async assertShareConnectOpen(expectedScope?: string): Promise<void> {
    const share = this.shareWorkspace();
    await share.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    if (expectedScope !== undefined) {
      const pill = share
        .getByRole('group', { name: 'Export scope', exact: true })
        .getByRole('button', { name: new RegExp(`^${escapeRegExp(expectedScope)}\\b`) });
      await poll(`Share & Connect scope '${expectedScope}' to be active`, async () =>
        (await pill.getAttribute('aria-pressed')) === 'true');
    }
  }

  async selectShareScope(scopeLabel: string): Promise<void> {
    const share = this.shareWorkspace();
    const pill = share
      .getByRole('group', { name: 'Export scope', exact: true })
      .getByRole('button', { name: new RegExp(`^${escapeRegExp(scopeLabel)}\\b`) });
    await pill.click({ timeout: UI_WAIT_MS });
    await poll(`Share & Connect scope '${scopeLabel}' to be active`, async () =>
      (await pill.getAttribute('aria-pressed')) === 'true');
  }

  async exportCombinedTrackInShare(format: 'GPX' | 'KML' | 'KMZ' | 'GeoJSON', fileName: string): Promise<void> {
    const share = this.shareWorkspace();
    const radio = share
      .getByRole('radiogroup', { name: 'Track file format', exact: true })
      .getByRole('radio', { name: new RegExp(`^${escapeRegExp(format)}\\b`) });
    await radio.click({ timeout: UI_WAIT_MS });
    await answerNativeDialog(this.requireApp(), 'save', this.requireWorkspace().exportPath(fileName));
    const ext = `.${format.toLowerCase()}`;
    await share.getByRole('button', { name: `Export Combined Track (${ext})`, exact: true }).click({ timeout: UI_WAIT_MS });
    await this.waitForDialogAnswersUsed('save');
  }

  async assertShareExportUnavailable(reasonText: string): Promise<void> {
    const share = this.shareWorkspace();
    await share.getByText(reasonText).first().waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    const btn = share.getByRole('button', { name: /^Export Combined Track/ });
    if (!(await btn.isDisabled())) {
      throw new Error('expected Export Combined Track button to be disabled when no flights match');
    }
  }

  async openShareSubtab(label: string): Promise<void> {
    const share = this.shareWorkspace();
    const tab = share.getByRole('tablist', { name: 'Share and Connect sections', exact: true }).getByRole('tab', { name: label, exact: true });
    await tab.click({ timeout: UI_WAIT_MS });
    await poll(`Share & Connect subtab '${label}' to be selected`, async () => (await tab.getAttribute('aria-selected')) === 'true');
  }

  async assertShareShows(text: string): Promise<void> {
    await this.shareWorkspace().getByText(text, { exact: true }).first().waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async assertMapInMainPane(): Promise<void> {
    await this.mainPaneContent('map').waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    if ((await this.mainPaneContent('player').count()) > 0) throw new Error('the player replaced the Archive map');
  }

  /** Picks the output in the save dialog, starting the export first when a form is waiting for it. */
  async startExportAndSaveAs(fileName: string): Promise<void> {
    const app = this.requireApp();
    const outPath = this.requireWorkspace().exportPath(fileName);
    const dialogWasOpen = await answerNativeDialog(app, 'save', outPath);
    if (!dialogWasOpen) {
      await this.requirePage().getByRole('dialog').getByRole('button', { name: 'Start export', exact: true }).click({
        timeout: UI_WAIT_MS,
      });
    }
    await this.waitForDialogAnswersUsed('save');
  }

  /** Queues the save answer before the click, since the picker opens without a form step. */
  async chooseAndSaveAs(label: string, fileName: string): Promise<void> {
    await answerNativeDialog(this.requireApp(), 'save', this.requireWorkspace().exportPath(fileName));
    await this.choose(label);
    await this.waitForDialogAnswersUsed('save');
  }

  async exportPhotoTrackFromTelemetryTab(fileName: string): Promise<void> {
    const page = this.requirePage();
    await page.getByRole('tab', { name: 'Telemetry', exact: true }).click({ timeout: UI_WAIT_MS });
    await answerNativeDialog(this.requireApp(), 'save', this.requireWorkspace().exportPath(fileName));
    await page.getByRole('button', { name: /Export Track/i }).click({ timeout: UI_WAIT_MS });
    await this.waitForDialogAnswersUsed('save');
  }

  async assertDialogOffers(title: string, label: string): Promise<void> {
    await this.dialog(title).getByRole('button', { name: label, exact: true }).waitFor({
      state: 'visible',
      timeout: UI_WAIT_MS,
    });
  }

  blockExportFolder(name: string): void {
    this.requireWorkspace().blockExportFolder(name);
  }

  async exportArchiveTrack(formatLabel: string, fileName: string): Promise<void> {
    const dialog = this.requirePage().getByRole('dialog');
    await dialog.getByLabel('Format', { exact: true }).selectOption({ label: formatLabel });
    await answerNativeDialog(this.requireApp(), 'save', this.requireWorkspace().exportPath(fileName));
    await dialog.getByRole('button', { name: 'Export…', exact: true }).click();
    await this.waitForDialogAnswersUsed('save');
  }

  /** Text of an error shown in an open dialog, including its technical details. */
  private async dialogError(): Promise<string | null> {
    const alert = this.requirePage().getByRole('dialog').locator('[role="alert"]').first();
    if ((await alert.count()) === 0) return null;
    return (await alert.evaluate((el) => {
      const text = el.querySelector('.notice-text')?.textContent ?? el.textContent ?? '';
      const details = el.querySelector('pre')?.textContent ?? '';
      return details ? `${text} (${details})` : text;
    })).trim();
  }

  async assertReported(message: string, timeout = EXPORT_WAIT_MS): Promise<void> {
    const status = this.requirePage()
      .locator('[role="status"]')
      .getByText(message, { exact: true })
      .first();
    await poll(`Drone Path to report "${message}"`, async () => {
      const error = await this.dialogError();
      if (error) throw new Error(`Drone Path reported an error: ${error}`);
      return (await status.count()) > 0;
    }, timeout, 250);
  }

  async assertMapVideo(fileName: string, recordingName: string): Promise<void> {
    const workspace = this.requireWorkspace();
    const clip = this.findClip(recordingName);
    const ffprobe = await workspace.ffprobePath();
    const outPath = workspace.exportPath(fileName);
    const probeDuration = (file: string): { duration: number; videoStreams: number } => {
      const json = JSON.parse(execFileSync(ffprobe, [
        '-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', file,
      ], { encoding: 'utf8' })) as { format?: { duration?: string }; streams?: Array<{ codec_type?: string }> };
      return {
        duration: Number(json.format?.duration ?? NaN),
        videoStreams: (json.streams ?? []).filter((stream) => stream.codec_type === 'video').length,
      };
    };
    const expected = probeDuration(clip.filePath).duration;
    const actual = await poll(`a playable video at ${fileName}`, async () => {
      const error = await this.dialogError();
      if (error) throw new Error(`Drone Path reported an error: ${error}`);
      if (!fs.existsSync(outPath)) return null;
      const probe = probeDuration(outPath);
      return probe.videoStreams > 0 && Number.isFinite(probe.duration) ? probe : null;
    }, EXPORT_WAIT_MS, 1_000);
    if (Math.abs(actual.duration - expected) > 0.6) {
      throw new Error(`expected a ${expected.toFixed(2)} s map video for '${recordingName}', got ${actual.duration.toFixed(2)} s`);
    }
  }

  async assertGpxTracks(fileName: string, recordings: readonly string[]): Promise<void> {
    const outPath = this.requireWorkspace().exportPath(fileName);
    const xml = await poll(`a GPX file at ${fileName}`, async () => {
      if (!fs.existsSync(outPath)) return null;
      const text = fs.readFileSync(outPath, 'utf8');
      return text.includes('</gpx>') ? text : null;
    }, TRACK_EXPORT_WAIT_MS, 250);
    const tracks = parseGpxTracks(xml);
    const clips = recordings.map((name) => this.findClip(name));
    const unmatched = tracks.filter((track) => !clips.some((clip) => trackFollowsClip(track, clip)));
    const missing = clips.filter((clip) => !tracks.some((track) => trackFollowsClip(track, clip)));
    if (tracks.length !== clips.length || unmatched.length > 0 || missing.length > 0) {
      throw new Error(
        `expected ${fileName} to hold exactly the tracks for ${recordings.join(', ')}; ` +
          `found ${tracks.length} track(s), missing ${missing.map((clip) => clip.recording).join(', ') || 'none'}, ` +
          `unexpected ${unmatched.map((track) => this.describeTrack(track)).join(', ') || 'none'}`,
      );
    }
  }

  async assertGpxPhotoWaypoint(
    fileName: string,
    photoName: string,
    altitudeM: number,
    headingDeg: number,
  ): Promise<void> {
    const outPath = this.requireWorkspace().exportPath(fileName);
    const xml = await poll(`a GPX file at ${fileName}`, async () => {
      if (!fs.existsSync(outPath)) return null;
      const text = fs.readFileSync(outPath, 'utf8');
      return text.includes('</gpx>') ? text : null;
    }, TRACK_EXPORT_WAIT_MS, 250);
    const clip = this.findClip(photoName);
    const expected = clip.waypoints[0];
    const wptMatch = /<wpt\s+lat="([^"]+)"\s+lon="([^"]+)"[^>]*>([\s\S]*?)<\/wpt>/.exec(xml);
    if (!wptMatch) {
      throw new Error(`expected ${fileName} to contain a GPX <wpt> for '${photoName}', got:\n${xml}`);
    }
    const lat = Number(wptMatch[1]);
    const lon = Number(wptMatch[2]);
    const body = wptMatch[3];
    if (Math.abs(lat - expected.lat) > 1e-4 || Math.abs(lon - expected.lon) > 1e-4) {
      throw new Error(
        `expected waypoint near (${expected.lat}, ${expected.lon}) for '${photoName}', got (${lat}, ${lon})`,
      );
    }
    const eleMatch = /<ele>([^<]+)<\/ele>/.exec(body);
    if (!eleMatch || Math.abs(Number(eleMatch[1]) - altitudeM) > 0.1) {
      throw new Error(`expected <ele>${altitudeM}</ele> for '${photoName}', got ${eleMatch?.[0] ?? 'none'}`);
    }
    if (!body.includes(`gimbalYaw=${headingDeg}`)) {
      throw new Error(`expected gimbalYaw=${headingDeg} in GPX waypoint for '${photoName}', got:\n${body}`);
    }
  }

  private describeTrack(track: readonly LatLon[]): string {
    const clip = this.requireWorkspace().clips.find((candidate) => trackFollowsClip(track, candidate));
    if (clip) return clip.recording;
    const first = track[0];
    return first ? `a track starting at ${first.lat}, ${first.lon}` : 'an empty track';
  }

  // ---- Review live telemetry -----------------------------------------------

  async assertReviewTelemetryVisible(): Promise<void> {
    const telemetry = this.requirePage().locator('.map-strip-telemetry');
    await telemetry.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    const text = (await telemetry.textContent()) ?? '';
    if (!/-?\d+\.\d+\s*m\/s/.test(text) || !/-?\d+\s*m\b/.test(text)) {
      throw new Error(`expected speed and altitude in Review map strip, got '${text}'`);
    }
  }

  async assertReviewTelemetryHidden(): Promise<void> {
    await this.requirePage().locator('.map-strip-telemetry').waitFor({ state: 'hidden', timeout: UI_WAIT_MS });
  }

  async assertReviewZoomControlsVisible(): Promise<void> {
    const controls = this.requirePage().getByRole('group', { name: 'Map controls' });
    for (const name of ['Zoom out', 'Zoom in']) {
      await controls.getByRole('button', { name, exact: true }).waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    }
  }

  async toggleMenuCheckbox(menu: string, item: string): Promise<void> {
    const page = this.requirePage();
    await page.getByRole('menubar').getByRole('menuitem', { name: menu, exact: true }).click();
    await page.getByRole('menu', { name: menu, exact: true }).getByRole('menuitemcheckbox', { name: item, exact: true }).click();
  }

  async assertMenuCheckboxState(menu: string, item: string, expectedChecked: boolean): Promise<void> {
    const page = this.requirePage();
    const trigger = page.getByRole('menubar').getByRole('menuitem', { name: menu, exact: true });
    await trigger.click();
    const row = page.getByRole('menu', { name: menu, exact: true }).getByRole('menuitemcheckbox', { name: item, exact: true });
    const actual = (await row.getAttribute('aria-checked')) === 'true';
    await page.keyboard.press('Escape');
    if (actual !== expectedChecked) {
      throw new Error(`expected '${item}' in ${menu} menu to be ${expectedChecked ? 'checked' : 'unchecked'}, got ${String(actual)}`);
    }
  }

  private playerRail(): Locator {
    return this.requirePage().locator('section[aria-label="Player companion rail"]');
  }

  private playerInspector(): Locator {
    return this.requirePage().locator('aside[aria-label="Player inspector"]');
  }

  async openMapStudio(): Promise<void> {
    const rail = this.playerRail();
    if (!(await rail.isVisible().catch(() => false))) {
      await this.requirePage().getByRole('button', { name: 'Show side panel', exact: true }).click({ timeout: UI_WAIT_MS });
      await rail.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    }
    const tab = rail.getByRole('tab', { name: 'Studio', exact: true });
    if ((await tab.getAttribute('aria-selected')) !== 'true') {
      await tab.click({ timeout: UI_WAIT_MS });
    }
    await this.playerInspector().waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async closeMapStudio(): Promise<void> {
    const rail = this.playerRail();
    const mapTab = rail.getByRole('tab', { name: 'Map', exact: true });
    if (await mapTab.isVisible().catch(() => false)) {
      await mapTab.click({ timeout: UI_WAIT_MS });
    } else {
      await rail.getByRole('button', { name: 'Panel layout', exact: true }).click({ timeout: UI_WAIT_MS });
      await this.requirePage().getByRole('menuitemradio', { name: 'Hide panel', exact: true }).click({ timeout: UI_WAIT_MS });
    }
    await this.playerInspector().waitFor({ state: 'hidden', timeout: UI_WAIT_MS });
  }

  async openPlayerInspectorTab(tabName: 'Shots' | 'Map Studio'): Promise<void> {
    const railTabName = tabName === 'Map Studio' ? 'Studio' : 'Shots';
    const rail = this.playerRail();
    if (!(await rail.isVisible().catch(() => false))) {
      await this.requirePage().getByRole('button', { name: 'Show side panel', exact: true }).click({ timeout: UI_WAIT_MS });
      await rail.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    }
    const tab = rail.getByRole('tab', { name: railTabName, exact: true });
    if ((await tab.getAttribute('aria-selected')) !== 'true') {
      await tab.click({ timeout: UI_WAIT_MS });
    }
    await this.playerInspector().waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async closePlayerInspector(_tabName: 'Shots' | 'Map Studio'): Promise<void> {
    await this.closeMapStudio();
  }

  async assertExportHudChipsOff(labels: readonly string[]): Promise<void> {
    const inspector = this.playerInspector();
    for (const label of labels) {
      const chip = inspector.locator('.hud-chips').getByRole('button', { name: new RegExp(`^${escapeRegExp(label)}\\b`) });
      const pressed = await chip.getAttribute('aria-pressed');
      if (pressed !== 'false') {
        throw new Error(`expected export HUD chip '${label}' to be off, got aria-pressed='${String(pressed)}'`);
      }
    }
  }

  async toggleExportHudChip(label: string): Promise<void> {
    const inspector = this.playerInspector();
    const chip = inspector.locator('.hud-chips').getByRole('button', { name: new RegExp(`^${escapeRegExp(label)}\\b`) });
    await chip.click();
  }

  // ---- Review fullscreen ---------------------------------------------------

  async chooseLiveTelemetryPlacement(label: string): Promise<void> {
    const page = this.requirePage();
    await page.getByRole('menubar').getByRole('menuitem', { name: 'View', exact: true }).click();
    await page.getByRole('menu', { name: 'View', exact: true })
      .getByRole('menuitemcheckbox', { name: 'Live telemetry', exact: true })
      .hover();
    const submenu = page.getByRole('menu', { name: 'Live telemetry placement', exact: true });
    await submenu.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    await submenu.getByRole('menuitemradio', { name: label, exact: true }).click();
  }

  async clickTransportButton(name: string): Promise<void> {
    const btn = this.requirePage().locator('.transport').getByRole('button', { name, exact: true });
    await btn.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    await btn.click();
  }

  async assertTransportButtonVisible(name: string): Promise<void> {
    const btn = this.requirePage().locator('.transport').getByRole('button', { name, exact: true });
    await btn.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async clickFullscreenControlsButton(name: string): Promise<void> {
    const controls = this.requirePage().getByRole('region', { name: 'Fullscreen playback controls', exact: true });
    const btn = controls.getByRole('button', { name, exact: true });
    await btn.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    await btn.click();
  }

  async assertReviewFullscreen(active: boolean): Promise<void> {
    const page = this.requirePage();
    await poll(`Review video frame fullscreen to be ${String(active)}`, async () => {
      return page.evaluate((expected) => {
        const frame = document.querySelector('.review-video-frame');
        if (!frame) return false;
        return (document.fullscreenElement === frame) === expected;
      }, active);
    });
  }

  async assertReviewFootageTelemetryVisible(): Promise<void> {
    const hud = this.requirePage().locator('.review-video-frame .review-telemetry-footage');
    await hud.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async assertFullscreenControlsVisible(visible: boolean): Promise<void> {
    const page = this.requirePage();
    await poll(`fullscreen playback controls to be ${visible ? 'visible' : 'hidden'}`, async () => {
      return page.evaluate((wantVisible) => {
        const bar = document.querySelector<HTMLElement>('.fullscreen-controls');
        if (!bar) return false;
        const style = getComputedStyle(bar);
        const hiddenAttr = bar.getAttribute('data-hidden') === 'true';
        if (wantVisible) {
          return !hiddenAttr && Number(style.opacity) > 0.5 && style.pointerEvents !== 'none';
        }
        return hiddenAttr && Number(style.opacity) === 0 && style.pointerEvents === 'none';
      }, visible);
    });
    if (visible) {
      const escChip = page.locator('.review-video-frame').getByText(/Esc to exit/i);
      if ((await escChip.count()) > 0) {
        throw new Error('unexpected "Esc to exit" chip rendered in fullscreen');
      }
    }
  }

  async waitForFullscreenInactivity(): Promise<void> {
    const page = this.requirePage();
    const frame = page.locator('.review-video-frame');
    const box = await frame.boundingBox({ timeout: UI_WAIT_MS });
    if (box) {
      await page.mouse.move(box.x + 80, box.y + 80);
    }
    await this.assertFullscreenControlsVisible(false);
  }

  async movePointerOverFullscreenFrame(): Promise<void> {
    const page = this.requirePage();
    const frame = page.locator('.review-video-frame');
    const box = await frame.boundingBox({ timeout: UI_WAIT_MS });
    if (!box) throw new Error('missing fullscreen video frame bounding box');
    await page.mouse.move(box.x + 120, box.y + 120, { steps: 3 });
  }

  // ---- Settings ------------------------------------------------------------

  private settingsDialog(): Locator {
    return this.requirePage().getByRole('dialog', { name: anyTranslationOf('settings.title') });
  }

  private languageSelect(): Locator {
    return this.settingsDialog().getByRole('combobox', { name: anyTranslationOf('settings.language') });
  }

  /** Opens Settings from the View menu in whichever language the interface currently uses. */
  async openSettings(): Promise<void> {
    const page = this.requirePage();
    const dialog = this.settingsDialog();
    if (await dialog.isVisible()) return;
    const view = anyTranslationOf('menumodel.view');
    await page.getByRole('menubar').getByRole('menuitem', { name: view }).click();
    await page.getByRole('menu', { name: view }).getByRole('menuitem', { name: anyTranslationOf('settings.menu') }).click();
    await dialog.waitFor({ state: 'visible', timeout: UI_WAIT_MS });
  }

  async assertManualLanguage(preference: string | null): Promise<void> {
    const page = this.requirePage();
    if (await this.settingsDialog().isVisible()) {
      await poll('language preference saved', () => this.languageSelect().isEnabled());
      await page.keyboard.press('Escape');
    }
    const language = await page.evaluate(() => window.dronepath!.getLanguage());
    if (language.preference !== preference) {
      throw new Error(`expected language preference ${preference}, got ${language.preference}`);
    }
    const locale = preference ?? this.requireWorkspace().systemLocale ?? language.locale;
    await poll('interface language', () => page.evaluate((code) => document.documentElement.lang === code, locale));
    const help = anyTranslationOf('menumodel.help');
    await page.getByRole('menubar').getByRole('menuitem', { name: help }).click();
    await page.getByRole('menu', { name: help }).getByRole('menuitem', { name: anyTranslationOf('menumodel.manual') }).click();
    const article = page.getByRole('article');
    const dir = path.join(REPO_ROOT, 'docs', 'user', locale === 'en' ? '' : locale);
    async function assertPage(file: string): Promise<void> {
      const title = fs.readFileSync(path.join(dir, file), 'utf8').match(/^# (.+)$/m)?.[1];
      if (!title) throw new Error(`missing title in ${file}`);
      // The reader displays the title above the article and hides its duplicate H1.
      await poll('localized page title', async () => (await page.locator('.help-page-title').innerText()) === title);
      await poll('localized article', async () => (await article.getAttribute('lang')) === locale);
    }
    await assertPage('README.md');
    await page.locator('nav a[href="#manual/cli-reference"]').click();
    await assertPage('cli-reference.md');
    const link = article.locator('a[href="#manual/cli"][data-manual-anchor]');
    const anchor = await link.getAttribute('data-manual-anchor');
    if (!anchor) throw new Error('missing CLI section anchor');
    await link.click();
    await assertPage('cli.md');
    await poll('linked CLI section in view', () => article.evaluate((reader, id) => {
      const heading = [...reader.querySelectorAll('h2, h3')].find((node) => node.id === id);
      if (!heading) return false;
      const bounds = reader.getBoundingClientRect();
      const target = heading.getBoundingClientRect();
      return target.top >= bounds.top - 1 && target.bottom <= bounds.bottom;
    }, anchor));
    await page.keyboard.press('Escape');
  }

  async chooseLanguage(languageLabel: string): Promise<void> {
    await this.openSettings();
    const select = this.languageSelect();
    await poll('the language setting to be editable', () => select.isEnabled());
    await select.selectOption({ label: languageLabel });
  }

  async assertChosenLanguage(languageLabel: string): Promise<void> {
    await this.openSettings();
    const select = this.languageSelect();
    let shown: string | null = null;
    await poll(`Settings to show '${languageLabel}' as the language`, async () => {
      shown = await select.evaluate((el: HTMLSelectElement) => el.selectedOptions[0]?.textContent ?? null);
      return shown === languageLabel;
    }).catch((cause: unknown) => {
      throw new Error(`expected Settings to show '${languageLabel}' as the language, got '${String(shown)}'`, { cause });
    });
  }

  async assertMenuBarShows(labels: readonly string[]): Promise<void> {
    const menubar = this.requirePage().getByRole('menubar');
    for (const label of labels) {
      await menubar.getByRole('menuitem', { name: label, exact: true }).waitFor({ state: 'visible', timeout: UI_WAIT_MS });
    }
  }

  blockSettingsSaves(): void {
    this.requireApp();
    this.requireWorkspace().blockAppStateWrites();
  }

  // ---- Diagnostics ---------------------------------------------------------

  async collectDiagnostics(diagnosticsDir: string): Promise<{
    screenshotPath: string | null;
    screenshotBuffer: Buffer | null;
    mainStderr: string;
    rendererLogs: string;
  }> {
    fs.mkdirSync(diagnosticsDir, { recursive: true });
    let screenshotBuffer: Buffer | null = null;
    let screenshotPath: string | null = null;

    if (this.page && !this.page.isClosed()) {
      try {
        screenshotBuffer = await this.page.screenshot({ timeout: DIAGNOSTICS_WAIT_MS });
        screenshotPath = path.join(diagnosticsDir, 'failure.png');
        fs.writeFileSync(screenshotPath, screenshotBuffer);
      } catch {
        screenshotBuffer = null;
        screenshotPath = null;
      }
    }

    if (this.workspace && fs.existsSync(this.workspace.exportsDir)) {
      fs.cpSync(this.workspace.exportsDir, path.join(diagnosticsDir, 'exports'), { recursive: true });
    }

    const mainStderr = this.mainStderrLines.join('\n');
    const rendererLogs = this.rendererLogLines.join('\n');
    fs.writeFileSync(path.join(diagnosticsDir, 'main-stderr.log'), mainStderr, 'utf8');
    fs.writeFileSync(path.join(diagnosticsDir, 'renderer.log'), rendererLogs, 'utf8');

    return { screenshotPath, screenshotBuffer, mainStderr, rendererLogs };
  }

  async dispose(): Promise<void> {
    try {
      await this.closeApp();
    } finally {
      this.workspace?.dispose();
      this.workspace = null;
    }
  }

  private async closeApp(): Promise<void> {
    const app = this.app;
    this.app = null;
    this.page = null;

    if (app) {
      const proc = app.process();
      try {
        await Promise.race([
          app.close(),
          new Promise<void>((resolve) => setTimeout(resolve, DIAGNOSTICS_WAIT_MS)),
        ]);
      } catch {
        // Fall through to hard kill if graceful shutdown stalled.
      }
      if (proc.exitCode === null && !proc.killed) {
        try {
          proc.kill('SIGKILL');
        } catch {
          // Process already exited.
        }
      }
    }
  }
}
