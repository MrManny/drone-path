import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { _electron } from 'playwright-core';
import type { ElectronApplication, Page } from 'playwright-core';

import { project } from 'drone-path-core/geo';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import { solidPng } from 'drone-path-engine/png';

import { resolveLocation } from '../shared/locations.js';
import { REPO_ROOT } from '../shared/paths.js';
import type { DesktopClipFixture, DesktopFixtureWorkspace } from './fixtures.js';

const MAIN_SCRIPT = path.join(REPO_ROOT, 'apps', 'desktop', 'app', 'main.mjs');
const require = createRequire(import.meta.url);

function computeFitBoundsZoom(bounds: Bbox, width: number, height: number, paddingPx: number, maxZoom: number): number {
  const targetWidth = Math.max(64, width - paddingPx * 2);
  const targetHeight = Math.max(64, height - paddingPx * 2);
  for (let zoom = maxZoom; zoom >= 0; zoom -= 1) {
    const sw = project(bounds.minLon, bounds.minLat, zoom);
    const ne = project(bounds.maxLon, bounds.maxLat, zoom);
    if (ne.x - sw.x <= targetWidth && sw.y - ne.y <= targetHeight) {
      return zoom;
    }
  }
  return 0;
}

function projectPointOnFittedCanvas(
  bounds: Bbox,
  point: LatLon,
  canvasWidth: number,
  canvasHeight: number,
): { x: number; y: number } {
  const zoom = computeFitBoundsZoom(bounds, canvasWidth, canvasHeight, 32, 16);
  const centerLat = (bounds.minLat + bounds.maxLat) / 2;
  const centerLon = (bounds.minLon + bounds.maxLon) / 2;
  const centerPx = project(centerLon, centerLat, zoom);
  const targetPx = project(point.lon, point.lat, zoom);
  return {
    x: canvasWidth / 2 + (targetPx.x - centerPx.x),
    y: canvasHeight / 2 + (targetPx.y - centerPx.y),
  };
}

export class DesktopAppDriver {
  private workspace: DesktopFixtureWorkspace | null = null;
  private app: ElectronApplication | null = null;
  private page: Page | null = null;
  private selectedRecording: string | null = null;
  private readonly mainStderrLines: string[] = [];
  private readonly rendererLogLines: string[] = [];

  attachWorkspace(workspace: DesktopFixtureWorkspace): void {
    this.workspace = workspace;
  }

  private requireWorkspace(): DesktopFixtureWorkspace {
    if (!this.workspace) throw new Error('desktop fixture workspace has not been prepared');
    return this.workspace;
  }

  private requirePage(): Page {
    if (!this.page) throw new Error('desktop application has not been launched');
    return this.page;
  }

  private findClip(recordingName: string): DesktopClipFixture {
    const workspace = this.requireWorkspace();
    const match = workspace.clips.find((clip) => clip.recording === recordingName);
    if (!match) throw new Error(`unknown fixture recording '${recordingName}'`);
    return match;
  }

  async launch(): Promise<void> {
    const workspace = this.requireWorkspace();
    const executablePath = require('electron') as string;

    const app = await _electron.launch({
      executablePath,
      args: [MAIN_SCRIPT, `--user-data-dir=${workspace.chromiumUserDataDir}`],
      cwd: REPO_ROOT,
      env: workspace.env,
      timeout: 45_000,
    });
    this.app = app;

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

    const page = await app.firstWindow({ timeout: 45_000 });
    this.page = page;
    page.on('console', (msg) => {
      this.rendererLogLines.push(`[console:${msg.type()}] ${msg.text()}`);
    });
    page.on('pageerror', (err) => {
      this.rendererLogLines.push(`[pageerror] ${err.stack ?? err.message}`);
    });

    await page.waitForLoadState('domcontentloaded');
    await page.locator('.archive-sidebar').waitFor({ state: 'visible', timeout: 30_000 });
    await page.getByTestId('archive-map-canvas').waitFor({ state: 'visible', timeout: 30_000 });

    const expectedCountLabel = `${workspace.clips.length} recording`;
    await page.locator('.archive-clips-counts .readout').filter({ hasText: expectedCountLabel }).waitFor({
      timeout: 30_000,
    });
    // Wait for initial map setup and startup scan to settle so fitBounds and vector paths are stable.
    await page.getByText('Preparing map…').waitFor({ state: 'hidden', timeout: 30_000 }).catch(() => undefined);
    await page.locator('[role="status"]').filter({ hasText: /^Scanning…/ }).waitFor({
      state: 'hidden',
      timeout: 30_000,
    }).catch(() => undefined);
    await page.waitForTimeout(300);
  }

  async selectFlightPathOnMap(recordingName: string): Promise<void> {
    const workspace = this.requireWorkspace();
    const page = this.requirePage();
    const clip = this.findClip(recordingName);
    const midpoint = clip.waypoints[Math.floor(clip.waypoints.length / 2)];
    const canvas = page.getByTestId('archive-map-canvas');
    const box = await canvas.boundingBox();
    if (!box) throw new Error('archive map canvas has no bounding box');

    const pos = projectPointOnFittedCanvas(workspace.overallBounds, midpoint, box.width, box.height);
    if (pos.x < 1 || pos.y < 1 || pos.x > box.width - 1 || pos.y > box.height - 1) {
      throw new Error(`computed map click (${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}) is outside ${box.width}x${box.height} canvas`);
    }

    await canvas.click({ position: { x: Math.round(pos.x), y: Math.round(pos.y) } });
    this.selectedRecording = recordingName;
  }

  async assertRecordingSelected(recordingName: string): Promise<void> {
    const page = this.requirePage();
    const clip = this.findClip(recordingName);
    const clipButton = page.locator(`[data-archive-clip="${clip.filePath.replace(/\\/g, '\\\\')}"][data-selected="true"]`);
    await clipButton.waitFor({ state: 'visible', timeout: 10_000 });
  }

  async openSelectedRecordingFromMap(): Promise<void> {
    const page = this.requirePage();
    const recordingName = this.selectedRecording;
    if (!recordingName) {
      throw new Error('no recording has been selected on the Archive map');
    }

    const popover = page.getByRole('region', { name: 'Clips at selected point' });
    if (await popover.isVisible().catch(() => false)) {
      await popover.getByText('Finding matching clips…').waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined);
      const hitButton = popover.getByRole('button', {
        name: new RegExp(`Open ${recordingName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} at .* in Review`),
      });
      await hitButton.click({ timeout: 10_000 });
      return;
    }

    await page.locator('.archive-map-open-btn').click({ timeout: 10_000 });
  }

  async assertReviewWorkspaceOpen(recordingName: string): Promise<void> {
    const page = this.requirePage();
    this.findClip(recordingName);

    await page.getByRole('button', { name: 'Back to map' }).waitFor({ state: 'visible', timeout: 20_000 });
    await page.locator('.stage .pane-video video').waitFor({ state: 'visible', timeout: 20_000 });
    await page.locator('.workspace-header .header-project small').filter({ hasText: /Recording · \d+:\d{2}/ }).waitFor({
      timeout: 20_000,
    });
    const sessionMatches = await page.evaluate(async () => {
      const api = (window as unknown as { dronepath?: { getSession?: () => Promise<{ video?: { src?: string } } | null> } }).dronepath;
      const session = await api?.getSession?.();
      return session?.video?.src ?? null;
    });
    if (!sessionMatches || !sessionMatches.includes(encodeURIComponent(recordingName))) {
      throw new Error(`expected active Review session for '${recordingName}', got '${String(sessionMatches)}'`);
    }
  }

  async startPointSearch(): Promise<void> {
    const page = this.requirePage();
    await page.getByRole('button', { name: 'What filmed here?' }).click({ timeout: 10_000 });
    await page.getByText('Select a point on the map').waitFor({ state: 'visible', timeout: 10_000 });
  }

  async clickLocationOnMap(locationName: string): Promise<void> {
    const workspace = this.requireWorkspace();
    const page = this.requirePage();
    const location = resolveLocation(locationName);
    const canvas = page.getByTestId('archive-map-canvas');
    const box = await canvas.boundingBox();
    if (!box) throw new Error('archive map canvas has no bounding box');

    const pos = projectPointOnFittedCanvas(workspace.overallBounds, location, box.width, box.height);
    if (pos.x < 1 || pos.y < 1 || pos.x > box.width - 1 || pos.y > box.height - 1) {
      throw new Error(`computed map click (${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}) is outside ${box.width}x${box.height} canvas`);
    }

    await canvas.click({ position: { x: Math.round(pos.x), y: Math.round(pos.y) } });
  }

  async assertPointPopoverContains(recordingName: string): Promise<void> {
    const page = this.requirePage();
    this.findClip(recordingName);
    const popover = page.getByRole('region', { name: 'Clips at selected point' });
    await popover.waitFor({ state: 'visible', timeout: 10_000 });
    await popover.getByText('Finding matching clips…').waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined);
    const hitButton = popover.getByRole('button', {
      name: new RegExp(`Open ${recordingName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} at .* in Review`),
    });
    await hitButton.waitFor({ state: 'visible', timeout: 10_000 });
  }

  async openRecordingFromPointPopover(recordingName: string): Promise<void> {
    const page = this.requirePage();
    this.findClip(recordingName);
    const popover = page.getByRole('region', { name: 'Clips at selected point' });
    await popover.waitFor({ state: 'visible', timeout: 10_000 });
    await popover.getByText('Finding matching clips…').waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined);
    const hitButton = popover.getByRole('button', {
      name: new RegExp(`Open ${recordingName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} at .* in Review`),
    });
    await hitButton.click({ timeout: 10_000 });
    this.selectedRecording = recordingName;
  }

  async assertReviewTimestampNear(expectedSec: number, toleranceSec = 0.5): Promise<void> {
    const page = this.requirePage();
    await page.waitForFunction(
      ({ target, tolerance }: { target: number; tolerance: number }) => {
        const video = document.querySelector('video');
        return video !== null && video.readyState >= 1 && Math.abs(video.currentTime - target) <= tolerance;
      },
      { target: expectedSec, tolerance: toleranceSec },
      { timeout: 15_000 },
    );
  }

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
        screenshotBuffer = await this.page.screenshot({ timeout: 5_000 });
        screenshotPath = path.join(diagnosticsDir, 'failure.png');
        fs.writeFileSync(screenshotPath, screenshotBuffer);
      } catch {
        screenshotBuffer = null;
        screenshotPath = null;
      }
    }

    const mainStderr = this.mainStderrLines.join('\n');
    const rendererLogs = this.rendererLogLines.join('\n');
    fs.writeFileSync(path.join(diagnosticsDir, 'main-stderr.log'), mainStderr, 'utf8');
    fs.writeFileSync(path.join(diagnosticsDir, 'renderer.log'), rendererLogs, 'utf8');

    return { screenshotPath, screenshotBuffer, mainStderr, rendererLogs };
  }

  async dispose(): Promise<void> {
    const app = this.app;
    this.app = null;
    this.page = null;

    if (app) {
      const proc = app.process();
      try {
        await Promise.race([
          app.close(),
          new Promise<void>((resolve) => setTimeout(resolve, 5_000)),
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

    this.workspace?.dispose();
    this.workspace = null;
  }
}
