// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONFIG, settingsPatchOf } from 'drone-path-engine/config';
import type { ArchiveFlightDto, MapPresetDto, RenderQueueStateDto, UiSession } from '../../shared/ipc.js';
import { MapStudioPanel } from '../../ui/components/MapStudioPanel.js';
import { installBridge } from './harness.js';

afterEach(() => {
  cleanup();
  delete window.dronepath;
});

function makeSession(overrides: Partial<UiSession> = {}): UiSession {
  return {
    filePath: '/clips/DJI_0001.MP4',
    fileName: 'DJI_0001.MP4',
    video: { src: 'app://video', width: 3840, height: 2160, fps: 30, frames: 900 },
    tileBase: 'app://tiles',
    bbox: null,
    durationSec: 30,
    scene: null,
    ...overrides,
  };
}

function makeFlight(): ArchiveFlightDto {
  const makeClip = (path: string) =>
    ({
      path,
      availability: 'online',
      scanStatus: 'ok',
      splitFromKey: null,
    }) as unknown as ArchiveFlightDto['clips'][number];
  return {
    flightId: 'flight-1',
    clips: [makeClip('/clips/DJI_0001.MP4'), makeClip('/clips/DJI_0002.MP4')],
  };
}

describe('MapStudioPanel', () => {
  it('applies presets, saves custom presets, and updates appearance live', async () => {
    const topoPreset: MapPresetDto = {
      id: 'builtin:mountain-topo-hud',
      name: 'Mountain Topo HUD',
      builtIn: true,
      settings: settingsPatchOf({ ...DEFAULT_CONFIG, style: 'topo', trailColor: '#e87f54' }),
    };
    const saveMapPreset = vi.fn(async ({ name, settings }: { name: string; settings: ReturnType<typeof settingsPatchOf> }) => {
      const preset: MapPresetDto = { id: 'custom:my-look', name, builtIn: false, settings };
      return { ok: true as const, preset, presets: [topoPreset, preset] };
    });

    installBridge({
      listMapPresets: vi.fn(async () => [topoPreset]),
      saveMapPreset,
      getRenderQueue: vi.fn(async () => ({ running: false, canceling: false, outDir: null, items: [] })),
      onRenderQueueUpdate: vi.fn(() => () => {}),
    });

    const onSettingsChange = vi.fn();
    render(
      <MapStudioPanel
        session={makeSession()}
        settings={DEFAULT_CONFIG}
        onSettingsChange={onSettingsChange}
      />,
    );

    const presetSelect = await screen.findByLabelText('Map Studio preset');
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Mountain Topo HUD' })).toBeTruthy();
    });

    fireEvent.change(presetSelect, { target: { value: 'builtin:mountain-topo-hud' } });
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({ style: 'topo', trailColor: '#e87f54' }),
    );

    fireEvent.click(screen.getByRole('radio', { name: 'Overview' }));
    expect(onSettingsChange).toHaveBeenCalledWith(expect.objectContaining({ view: 'overview' }));

    fireEvent.click(screen.getByRole('radio', { name: 'Degrees' }));
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({ headingFormat: 'degrees' }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Save preset' }));
    fireEvent.change(screen.getByPlaceholderText('Preset name'), { target: { value: 'My Look' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(saveMapPreset).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'My Look' }),
      );
    });
  });

  it('controls Readout Size presets and updates live HUD preview for scale and dark trail color', () => {
    const onSettingsChange = vi.fn();
    const { rerender } = render(
      <MapStudioPanel
        session={makeSession()}
        settings={{
          ...DEFAULT_CONFIG,
          hud: { heading: true, alt: true, speed: true },
          hudScale: 1,
          trailColor: '#1a237e',
        }}
        onSettingsChange={onSettingsChange}
      />,
    );

    const small = screen.getByRole('radio', { name: 'Small' });
    const medium = screen.getByRole('radio', { name: 'Medium' });
    const large = screen.getByRole('radio', { name: 'Large' });
    expect(medium.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(large);
    expect(onSettingsChange).toHaveBeenLastCalledWith(expect.objectContaining({ hudScale: 1.35 }));
    fireEvent.click(small);
    expect(onSettingsChange).toHaveBeenLastCalledWith(expect.objectContaining({ hudScale: 0.75 }));

    const preview = screen.getByRole('group', { name: 'Readout preview' });
    expect(preview.style.getPropertyValue('--hud-readout-scale')).toBe('1');
    expect(preview.style.getPropertyValue('--hud-readout-bg')).toBe('rgba(248,250,252,0.92)');
    expect(preview.style.getPropertyValue('--hud-readout-fg')).toBe('#0e131c');

    rerender(
      <MapStudioPanel
        session={makeSession()}
        settings={{
          ...DEFAULT_CONFIG,
          hud: { heading: true, alt: true, speed: true },
          hudScale: 1.35,
          trailColor: '#41f0ff',
        }}
        onSettingsChange={onSettingsChange}
      />,
    );
    expect(screen.getByRole('radio', { name: 'Large' }).getAttribute('aria-checked')).toBe('true');
    expect(preview.style.getPropertyValue('--hud-readout-scale')).toBe('1.35');
    expect(preview.style.getPropertyValue('--hud-readout-bg')).toBe('rgba(14,19,28,0.9)');
    expect(preview.style.getPropertyValue('--hud-readout-fg')).toBe('#ffffff');

    rerender(
      <MapStudioPanel
        session={makeSession()}
        settings={{
          ...DEFAULT_CONFIG,
          hud: { heading: false, alt: false, speed: false },
          hudScale: 1,
        }}
        onSettingsChange={onSettingsChange}
      />,
    );
    expect(screen.getByRole<HTMLButtonElement>('radio', { name: 'Small' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('radio', { name: 'Medium' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('radio', { name: 'Large' }).disabled).toBe(true);
    expect(screen.queryByRole('group', { name: 'Readout preview' })).toBeNull();
  });

  it('selects HUD positions across six anchors, updates live preview, and disables when HUD is off', () => {
    const onSettingsChange = vi.fn();
    const { rerender } = render(
      <MapStudioPanel
        session={makeSession()}
        settings={{
          ...DEFAULT_CONFIG,
          hud: { heading: true, alt: true, speed: true },
          hudPosition: 'top-left',
        }}
        onSettingsChange={onSettingsChange}
      />,
    );

    const topLeft = screen.getByRole('radio', { name: 'Top left' });
    const topCenter = screen.getByRole('radio', { name: 'Top center' });
    const bottomRight = screen.getByRole('radio', { name: 'Bottom right' });
    expect(topLeft.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(topCenter);
    expect(onSettingsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ hudPosition: 'top-center' }),
    );
    fireEvent.click(bottomRight);
    expect(onSettingsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ hudPosition: 'bottom-right' }),
    );

    const preview = screen.getByRole('group', { name: 'Readout preview' });
    expect(preview.getAttribute('data-hud-position')).toBe('top-left');

    rerender(
      <MapStudioPanel
        session={makeSession()}
        settings={{
          ...DEFAULT_CONFIG,
          hud: { heading: true, alt: true, speed: true },
          hudPosition: 'bottom-right',
        }}
        onSettingsChange={onSettingsChange}
      />,
    );
    expect(screen.getByRole('radio', { name: 'Bottom right' }).getAttribute('aria-checked')).toBe('true');
    expect(preview.getAttribute('data-hud-position')).toBe('bottom-right');

    rerender(
      <MapStudioPanel
        session={makeSession()}
        settings={{
          ...DEFAULT_CONFIG,
          hud: { heading: false, alt: false, speed: false },
          hudPosition: 'bottom-right',
        }}
        onSettingsChange={onSettingsChange}
      />,
    );
    expect(screen.getByRole<HTMLButtonElement>('radio', { name: 'Top left' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('radio', { name: 'Bottom right' }).disabled).toBe(true);
  });

  it('commits custom sizes on blur and flags out-of-range ones', () => {
    const onSettingsChange = vi.fn();
    render(
      <MapStudioPanel
        session={makeSession()}
        settings={DEFAULT_CONFIG}
        onSettingsChange={onSettingsChange}
      />,
    );

    fireEvent.change(screen.getByLabelText('Size'), { target: { value: 'custom' } });
    const width = screen.getByLabelText<HTMLInputElement>('Width');
    const height = screen.getByLabelText<HTMLInputElement>('Height');

    fireEvent.change(width, { target: { value: '1000' } });
    expect(onSettingsChange).not.toHaveBeenCalled();
    fireEvent.keyDown(width, { key: 'Enter' });
    fireEvent.blur(width);
    expect(onSettingsChange).toHaveBeenLastCalledWith(expect.objectContaining({ width: 1000 }));

    onSettingsChange.mockClear();
    for (const value of ['4', '40', '400', '4000']) fireEvent.change(height, { target: { value } });
    expect(screen.getByText('Must be between 320 and 3,840.')).toBeTruthy();
    expect(height.getAttribute('aria-invalid')).toBe('true');
    fireEvent.blur(height);
    expect(onSettingsChange).not.toHaveBeenCalled();
    expect(height.value).toBe(String(DEFAULT_CONFIG.height));
  });

  it('keeps a custom size editable while a typed value passes through a preset', () => {
    const onSettingsChange = vi.fn();
    render(
      <MapStudioPanel
        session={makeSession()}
        settings={{ ...DEFAULT_CONFIG, width: 1080, height: 1000 }}
        onSettingsChange={onSettingsChange}
      />,
    );

    const height = screen.getByLabelText<HTMLInputElement>('Height');
    for (const value of ['1', '10', '108', '1080', '1081']) fireEvent.change(height, { target: { value } });
    expect(onSettingsChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Height')).toBe(height);
  });

  it('starts whole-flight batch renders with sidecar tracks and shows queue cancel/retry', async () => {
    const queueListener: { current: ((state: RenderQueueStateDto) => void) | null } = {
      current: null,
    };
    const planBatchRender = vi.fn(async () => ({
      ok: true as const,
      outDir: '/exports',
      items: [],
      existingPaths: [],
    }));
    const startBatchRender = vi.fn(async () => ({ ok: true as const }));
    const cancelBatchRender = vi.fn(async () => ({ ok: true as const }));
    const retryBatchRenderItem = vi.fn(async () => ({ ok: true as const }));
    const pickRenderOutputDir = vi.fn(async () => ({ ok: true as const, dir: '/exports' }));

    installBridge({
      listMapPresets: vi.fn(async () => []),
      pickRenderOutputDir,
      planBatchRender,
      startBatchRender,
      cancelBatchRender,
      retryBatchRenderItem,
      getRenderQueue: vi.fn(async () => ({ running: false, canceling: false, outDir: null, items: [] })),
      onRenderQueueUpdate: vi.fn((cb: (state: RenderQueueStateDto) => void) => {
        queueListener.current = cb;
        return () => {};
      }),
    });

    render(
      <MapStudioPanel
        session={makeSession()}
        flight={makeFlight()}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Choose…' }));
    await waitFor(() => expect(screen.getByText('exports')).toBeTruthy());

    fireEvent.change(screen.getByLabelText('Sidecar flight track'), { target: { value: 'gpx' } });
    fireEvent.click(screen.getByRole('button', { name: /Render Whole Flight \(2 clips\)/ }));

    await waitFor(() => {
      expect(startBatchRender).toHaveBeenCalledWith(
        expect.objectContaining({
          clipPaths: ['/clips/DJI_0001.MP4', '/clips/DJI_0002.MP4'],
          outDir: '/exports',
          sidecarTrackFormat: 'gpx',
        }),
      );
    });

    queueListener.current?.({
      running: true,
      canceling: false,
      outDir: '/exports',
      items: [
        {
          id: 'render-1',
          clipPath: '/clips/DJI_0001.MP4',
          fileName: 'DJI_0001.MP4',
          outPath: '/exports/DJI_0001-map.mp4',
          sidecarPath: '/exports/DJI_0001.gpx',
          status: 'rendering',
          fraction: 0.45,
        },
      ],
    });

    await waitFor(() => expect(screen.getByText('45%')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(cancelBatchRender).toHaveBeenCalledTimes(1);

    queueListener.current?.({
      running: false,
      canceling: false,
      outDir: '/exports',
      items: [
        {
          id: 'render-1',
          clipPath: '/clips/DJI_0001.MP4',
          fileName: 'DJI_0001.MP4',
          outPath: '/exports/DJI_0001-map.mp4',
          sidecarPath: '/exports/DJI_0001.gpx',
          status: 'error',
          fraction: 0.45,
          error: { code: 'UNKNOWN', detail: 'boom' },
        },
      ],
    });

    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retryBatchRenderItem).toHaveBeenCalledWith('render-1');
  });
});
