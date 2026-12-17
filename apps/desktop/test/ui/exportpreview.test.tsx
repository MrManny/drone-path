// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ArchiveClipDto, UiSession } from '../../shared/ipc.js';
import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { RenderConfig } from 'drone-path-engine/config';
import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import { TILE_SOURCES } from 'drone-path-engine/tilesources';
import { ExportPreview } from '../../ui/components/ExportPreview.js';
import { archiveClipScene } from '../../ui/lib/restylemeta.js';
import type { FakeObserver } from './harness.js';
import { installResizeObserverStub } from './harness.js';
import { mountDesktopStyles } from './stylesheet.js';

const boot = vi.hoisted(() => ({
  scenes: [] as Scene[],
  calls: [] as { host: HTMLElement; data: SceneData }[],
}));

vi.mock('drone-path-engine/renderer/boot', async () => {
  const { createFakeScene } = await import('./harness.js');
  return {
    bootScene: (host: HTMLElement, data: SceneData): Scene => {
      boot.calls.push({ host, data });
      const scene = createFakeScene();
      boot.scenes.push(scene);
      return scene;
    },
  };
});

vi.mock('leaflet', () => ({ default: {} }));

const DATA: SceneData = {
  style: 'satellite',
  trailColor: null,
  tileUrl: 'app://bundle/tiles/satellite/{z}/{x}/{y}.png',
  tileSource: TILE_SOURCES.satellite,
  view: 'follow',
  width: 768,
  height: 768,
  zoom: 15,
  center: { lat: 46.61, lon: 14.26 },
  attribution: 'Test Attribution',
  lat: [46.61, 46.611, 46.612],
  lon: [14.26, 14.261, 14.262],
  alt: [10, 11, 12],
  speed: [2.5, 3.1, 3.4],
  headingDeg: [0, 90, 180],
  hud: { heading: true, alt: true, speed: true },
  trailLat: [46.61, 46.611, 46.612],
  trailLon: [14.26, 14.261, 14.262],
  trailFrame: [0, 1, 2],
};

const SESSION: UiSession = {
  fileName: 'recording.mp4',
  filePath: '/clips/recording.mp4',
  scene: DATA,
  video: { src: 'app://bundle/media/video', fps: 30, frames: 300, width: 1280, height: 720 },
  tileBase: 'app://bundle/tiles',
  bbox: { minLat: 46.605, maxLat: 46.615, minLon: 14.255, maxLon: 14.265 },
  durationSec: 10,
};

const CONFIG: RenderConfig = { ...DEFAULT_CONFIG, width: 768, height: 768 };

let observers: FakeObserver[] = [];

beforeEach(() => {
  observers = installResizeObserverStub();
  boot.calls.length = 0;
  boot.scenes.length = 0;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPreview(overrides: Partial<{ config: RenderConfig; frame: number; note: boolean }> = {}) {
  return render(
    <ExportPreview
      session={SESSION}
      config={overrides.config ?? CONFIG}
      size={{ width: 1280, height: 720 }}
      frame={overrides.frame ?? 100}
      note={overrides.note ?? false}
    />,
  );
}

function scene(): Scene {
  return boot.scenes[0];
}

describe('ExportPreview scene', () => {
  it('boots the shared scene planned at the output size', async () => {
    const { container } = renderPreview();
    await waitFor(() => expect(boot.calls).toHaveLength(1));
    const { host, data } = boot.calls[0];
    expect(host).toBe(container.querySelector('.scene-host'));
    expect(data.width).toBe(1280);
    expect(data.height).toBe(720);
    expect(data.tileUrl).toBe('app://bundle/tiles/satellite/{z}/{x}/{y}.png');
  });

  it('stands on the representative frame and re-seeks when it changes', async () => {
    const { rerender } = renderPreview({ frame: 100 });
    await waitFor(() => expect(scene().setFrame).toHaveBeenCalledWith(100));
    rerender(
      <ExportPreview session={SESSION} config={CONFIG} size={{ width: 1280, height: 720 }} frame={200} />,
    );
    await waitFor(() => expect(scene().setFrame).toHaveBeenCalledWith(200));
  });

  it('restyles the scene in place when the data changes', async () => {
    const { rerender } = renderPreview();
    await waitFor(() => expect(boot.calls).toHaveLength(1));
    rerender(
      <ExportPreview
        session={SESSION}
        config={{ ...CONFIG, style: 'topo' }}
        size={{ width: 1280, height: 720 }}
        frame={100}
      />,
    );
    await waitFor(() =>
      expect(scene().update).toHaveBeenCalledWith(
        expect.objectContaining({ tileUrl: 'app://bundle/tiles/topo/{z}/{x}/{y}.png' }),
      ),
    );
    expect(boot.calls).toHaveLength(1);
  });

  it('re-lays out the scene when the frame box resizes', async () => {
    renderPreview();
    await waitFor(() => expect(boot.calls).toHaveLength(1));
    expect(observers[0].observed).toBe(true);

    act(() => observers[0].cb([] as never, {} as never));
    expect(scene().relayout).toHaveBeenCalledTimes(1);
  });

  it('disposes the scene and stops observing on unmount', async () => {
    const { unmount } = renderPreview();
    await waitFor(() => expect(boot.calls).toHaveLength(1));
    unmount();
    expect(scene().dispose).toHaveBeenCalledTimes(1);
    expect(observers[0].disconnected).toBe(true);
    act(() => observers[0].cb([] as never, {} as never));
    expect(scene().relayout).not.toHaveBeenCalled();
  });

  it('keeps the scene stacking inside its own box without claiming the player host id', async () => {
    const { container } = renderPreview();
    await waitFor(() => expect(boot.calls).toHaveLength(1));
    const host = container.querySelector('.scene-host') as HTMLElement;
    const stylesheet = mountDesktopStyles();
    expect(getComputedStyle(host).isolation).toBe('isolate');
    stylesheet.remove();
    expect(host.id).toBe('');
  });
});

describe('ExportPreview output framing', () => {
  it('shows the caption as an h3 and the committed size (#411)', () => {
    const { getByText } = renderPreview();
    expect(screen.getByRole('heading', { level: 3, name: 'Output preview' })).toBeTruthy();
    expect(getByText('1280×720')).toBeTruthy();
  });

  it('states the map-only rule only when the form asks for it', () => {
    const { getByText, queryByText, rerender } = renderPreview({ note: true });
    expect(getByText('Export captures the map, not the source recording.')).toBeTruthy();
    rerender(
      <ExportPreview
        session={SESSION}
        config={CONFIG}
        size={{ width: 1280, height: 720 }}
        frame={100}
        note={false}
      />,
    );
    expect(queryByText('Export captures the map, not the source recording.')).toBeNull();
  });

  it.for([
    { label: 'landscape', width: 1280, height: 720 },
    { label: 'square', width: 768, height: 768 },
    { label: 'portrait', width: 720, height: 1280 },
  ])('keeps the $label frame box at its output aspect ratio and viewport-fitted cap', ({ width, height }) => {
    const { container } = render(
      <ExportPreview
        session={SESSION}
        config={CONFIG}
        size={{ width, height }}
        frame={100}
        note={false}
      />,
    );
    const frame = container.querySelector('.export-preview-frame') as HTMLElement;
    expect(frame.style.aspectRatio).toBe(`${width} / ${height}`);
    expect(frame.style.getPropertyValue('--export-preview-cap')).toBe(
      `calc(clamp(140px, calc(100vh - 350px), 300px) * ${width} / ${height})`,
    );
  });

  it('can hide the inline size and codec readout while keeping the card and clip target', () => {
    const clip: ArchiveClipDto = {
      path: 'E:\\Flights\\harbor-pass.mp4',
      size: 1000,
      mtimeMs: 1000,
      status: 'ok',
      availability: 'online',
      video: {
        fps: { num: 30, den: 1, value: 30, str: '30' },
        frames: 90,
        width: 1920,
        height: 1080,
        durationSec: 3,
      },
      cameraCreationTime: null,
      telemetry: { source: 'srt', method: 'srt-cues', fixCount: 3, noLock: 0, trackDistanceM: 120 },
      bbox: { minLat: 46.6, maxLat: 46.61, minLon: 14.2, maxLon: 14.21 },
      track: [[
        { lat: 46.6, lon: 14.2, tSec: 0 },
        { lat: 46.605, lon: 14.205, tSec: 1 },
        { lat: 46.61, lon: 14.21, tSec: 2 },
      ]],
      error: null,
    };
    const { container, queryByText } = render(
      <ExportPreview
        session={null}
        clip={clip}
        config={CONFIG}
        size={{ width: 1280, height: 720 }}
        frame={1}
        note={false}
        summary={false}
      />,
    );
    expect(screen.getByRole('heading', { level: 3, name: 'Output preview' })).toBeTruthy();
    expect(queryByText('1280×720')).toBeNull();
    expect(container.querySelector('.export-output-card')).toBeTruthy();
    expect(container.querySelector('.export-preview-target')?.textContent).toBe('harbor-pass.mp4');
  });

  it('renders no footage anywhere in the preview', () => {
    const { container } = renderPreview();
    expect(container.querySelector('video')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });

  it('plans the preview from an archive clip track without an open player session (#496)', async () => {
    const clip: ArchiveClipDto = {
      path: 'E:\\Flights\\harbor-pass.mp4',
      size: 1000,
      mtimeMs: 1000,
      status: 'ok',
      availability: 'online',
      video: {
        fps: { num: 30, den: 1, value: 30, str: '30' },
        frames: 90,
        width: 1920,
        height: 1080,
        durationSec: 3,
      },
      cameraCreationTime: null,
      telemetry: { source: 'srt', method: 'srt-cues', fixCount: 3, noLock: 0, trackDistanceM: 120 },
      bbox: { minLat: 46.6, maxLat: 46.61, minLon: 14.2, maxLon: 14.21 },
      track: [[
        { lat: 46.6, lon: 14.2, tSec: 0 },
        { lat: 46.605, lon: 14.205, tSec: 1 },
        { lat: 46.61, lon: 14.21, tSec: 2 },
      ]],
      error: null,
    };
    render(
      <ExportPreview
        session={null}
        clip={clip}
        config={{ ...CONFIG, style: 'topo' }}
        size={{ width: 1280, height: 720 }}
        frame={1}
        note
      />,
    );
    await waitFor(() => expect(boot.calls).toHaveLength(1));
    expect(boot.calls[0].data.lat).toEqual([46.6, 46.605, 46.61]);
    expect(boot.calls[0].data.tileUrl).toBe('app://bundle/tiles/topo/{z}/{x}/{y}.png');
    expect(screen.getByText('harbor-pass.mp4')).toBeTruthy();
  });

  it('plans archive clip previews from the loaded preview session telemetry', async () => {
    const clip: ArchiveClipDto = {
      path: 'E:\\Flights\\harbor-pass.mp4',
      size: 1000,
      mtimeMs: 1000,
      status: 'ok',
      availability: 'online',
      video: {
        fps: { num: 30, den: 1, value: 30, str: '30' },
        frames: 90,
        width: 1920,
        height: 1080,
        durationSec: 3,
      },
      cameraCreationTime: null,
      telemetry: { source: 'srt', method: 'srt-cues', fixCount: 3, noLock: 0, trackDistanceM: 120 },
      bbox: { minLat: 46.6, maxLat: 46.61, minLon: 14.2, maxLon: 14.21 },
      track: [[
        { lat: 46.6, lon: 14.2, tSec: 0 },
        { lat: 46.605, lon: 14.205, tSec: 1 },
        { lat: 46.61, lon: 14.21, tSec: 2 },
      ]],
      error: null,
    };
    const previewSession: UiSession = {
      ...SESSION,
      scene: {
        ...DATA,
        alt: [45, 50, 55],
        speed: [5.2, 6.4, 7.1],
        hud: { heading: true, alt: true, speed: true },
      },
    };

    render(
      <ExportPreview
        session={null}
        previewSession={previewSession}
        clip={clip}
        config={{ ...CONFIG, hud: { heading: true, alt: true, speed: true } }}
        size={{ width: 1280, height: 720 }}
        frame={1}
        note
      />,
    );

    await waitFor(() => expect(boot.calls).toHaveLength(1));
    expect(boot.calls[0].data).toEqual(
      expect.objectContaining({
        alt: [45, 50, 55],
        speed: [5.2, 6.4, 7.1],
        hud: { heading: true, alt: true, speed: true },
      }),
    );
    expect(screen.getByText('harbor-pass.mp4')).toBeTruthy();

    const withTelemetry = archiveClipScene(clip, { ...CONFIG, hud: { heading: true, alt: true, speed: true } }, { width: 1280, height: 720 }, {
      alt: [45, 50, 55],
      speed: [5.2, 6.4, 7.1],
    });
    expect(withTelemetry.alt).toEqual([45, 50, 55]);
    expect(withTelemetry.speed).toEqual([5.2, 6.4, 7.1]);
    expect(withTelemetry.hud).toEqual({ heading: true, alt: true, speed: true });
  });
});
