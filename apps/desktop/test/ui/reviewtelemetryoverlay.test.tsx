// @vitest-environment jsdom
import { createRef } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HEADING_ARROW_PATH } from 'drone-path-engine/renderer/dom';
import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import { PlayerStage } from '../../ui/components/PlayerStage.js';
import { ReviewTelemetryOverlay } from '../../ui/components/ReviewTelemetryOverlay.js';
import type { FrameSource } from '../../ui/lib/framestore.js';
import {
  EMPTY_HUD_TELEMETRY,
  liveHudTelemetryAt,
  sameLiveHudTelemetry,
} from '../../ui/lib/stripreadout.js';
import { SESSION, installResizeObserverStub } from './harness.js';

const fakeScene = await vi.hoisted(async (): Promise<Scene> => {
  const { createFakeScene } = await import('./harness.js');
  return createFakeScene();
});

vi.mock('../../ui/components/MapIsland.js', async () => {
  const { slotMapIslandMock } = await import('./harness.js');
  return slotMapIslandMock(() => fakeScene);
});

const TELEMETRY_SCENE = {
  ...SESSION.scene,
  headingDeg: [135, 180],
  alt: [42.4, 55.0],
  speed: [11.2, 14.6],
} as unknown as SceneData;

const FRAME_ZERO: FrameSource = { get: () => 0, subscribe: () => () => {} };

beforeEach(() => {
  installResizeObserverStub();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('liveHudTelemetryAt', () => {
  it('samples heading, altitude, and speed for the requested frame', () => {
    expect(liveHudTelemetryAt(TELEMETRY_SCENE, 0)).toEqual({
      headingDeg: 135,
      alt: 42,
      speed: 11.2,
    });
    expect(liveHudTelemetryAt(TELEMETRY_SCENE, 1)).toEqual({
      headingDeg: 180,
      alt: 55,
      speed: 14.6,
    });
  });

  it('returns empty telemetry when data is absent', () => {
    expect(liveHudTelemetryAt(null, 0)).toEqual(EMPTY_HUD_TELEMETRY);
    expect(sameLiveHudTelemetry(EMPTY_HUD_TELEMETRY, { headingDeg: null, alt: null, speed: null })).toBe(
      true,
    );
  });
});

describe('ReviewTelemetryOverlay', () => {
  it('renders export-style HDG, ALT, and SPD chips with the directional SVG arrow', () => {
    const { container } = render(
      <ReviewTelemetryOverlay source={TELEMETRY_SCENE} frame={FRAME_ZERO} enabled style="satellite" />,
    );
    expect(screen.getByLabelText('Heading, 135°')).toBeTruthy();
    expect(screen.getByLabelText('Altitude, 42 m')).toBeTruthy();
    expect(screen.getByLabelText('Speed, 11.2 m/s')).toBeTruthy();
    const arrowPath = container.querySelector('.chip-arrow svg path');
    expect(arrowPath?.getAttribute('d')).toBe(HEADING_ARROW_PATH);
  });

  it('omits unavailable altitude and keeps the remaining readouts in order', () => {
    render(
      <ReviewTelemetryOverlay
        source={{ ...TELEMETRY_SCENE, alt: [] }}
        frame={FRAME_ZERO}
        enabled
        headingFormat="degrees"
      />,
    );
    const group = screen.getByRole('group');
    expect(Array.from(group.children, (chip) => chip.textContent)).toEqual(['HDG135°', 'SPD11.2m/s']);
    expect(screen.queryByLabelText(/Altitude/)).toBeNull();
  });

  it('switches readout custom properties to light palette for dark trail colors', () => {
    const { rerender } = render(
      <ReviewTelemetryOverlay
        source={TELEMETRY_SCENE}
        frame={FRAME_ZERO}
        enabled
        style="satellite"
        trailColor="#1a237e"
      />,
    );
    const group = screen.getByRole('group');
    expect(group.style.getPropertyValue('--hud-readout-accent')).toBe('rgba(26,35,126,1)');
    expect(group.style.getPropertyValue('--hud-readout-bg')).toBe('rgba(248,250,252,0.92)');
    expect(group.style.getPropertyValue('--hud-readout-fg')).toBe('#0e131c');
    expect(group.style.getPropertyValue('--hud-readout-border')).toBe('rgba(14,19,28,0.18)');

    rerender(
      <ReviewTelemetryOverlay
        source={TELEMETRY_SCENE}
        frame={FRAME_ZERO}
        enabled
        style="satellite"
        trailColor="#41f0ff"
      />,
    );
    expect(group.style.getPropertyValue('--hud-readout-bg')).toBe('rgba(14,19,28,0.9)');
    expect(group.style.getPropertyValue('--hud-readout-fg')).toBe('#ffffff');
    expect(group.style.getPropertyValue('--hud-readout-border')).toBe('rgba(255,255,255,0.20)');

    rerender(
      <ReviewTelemetryOverlay
        source={TELEMETRY_SCENE}
        frame={FRAME_ZERO}
        enabled
        style="satellite"
      />,
    );
    expect(group.style.getPropertyValue('--hud-readout-bg')).toBe('rgba(14,19,28,0.9)');
    expect(group.style.getPropertyValue('--hud-readout-fg')).toBe('#ffffff');
    expect(group.style.getPropertyValue('--hud-readout-accent')).toBe('#e87f54');
  });

  it('sets --hud-readout-scale when hudScale is provided', () => {
    render(
      <ReviewTelemetryOverlay
        source={TELEMETRY_SCENE}
        frame={FRAME_ZERO}
        enabled
        style="satellite"
        hudScale={1.35}
      />,
    );
    expect(screen.getByRole('group').style.getPropertyValue('--hud-readout-scale')).toBe('1.35');
  });

  it('applies data-hud-position defaulting to top-left and reflecting hudPosition', () => {
    const { rerender } = render(
      <ReviewTelemetryOverlay
        source={TELEMETRY_SCENE}
        frame={FRAME_ZERO}
        enabled
        style="satellite"
      />,
    );
    expect(screen.getByRole('group').getAttribute('data-hud-position')).toBe('top-left');

    rerender(
      <ReviewTelemetryOverlay
        source={TELEMETRY_SCENE}
        frame={FRAME_ZERO}
        enabled
        style="satellite"
        hudPosition="bottom-right"
      />,
    );
    expect(screen.getByRole('group').getAttribute('data-hud-position')).toBe('bottom-right');
  });
});

describe('PlayerStage live telemetry placement (#689)', () => {
  function renderStage(
    telemetryPlacement: 'outside' | 'footage' | 'map',
    showTelemetry = true,
  ) {
    return render(
      <PlayerStage
        video={SESSION.video}
        sceneData={TELEMETRY_SCENE}
        layout="split"
        mapOpen
        videoRef={createRef<HTMLVideoElement>()}
        onScene={() => {}}
        onReplayFrame={() => {}}
        onPlayState={() => {}}
        notice={null}
        railWidth={null}
        onRailWidthChange={() => {}}
        pipRect={null}
        onPipRectChange={() => {}}
        showTelemetry={showTelemetry}
        telemetryPlacement={telemetryPlacement}
        frame={FRAME_ZERO}
      />,
    );
  }

  it('shows live telemetry only outside footage and map when placement is outside', () => {
    const { container } = renderStage('outside', true);
    expect(container.querySelector('.map-strip-telemetry')).not.toBeNull();
    expect(container.querySelector('.review-telemetry-footage')).toBeNull();
    expect(container.querySelector('.review-telemetry-map')).toBeNull();
  });

  it('shows live telemetry only on footage when placement is footage', () => {
    const { container } = renderStage('footage', true);
    expect(container.querySelector('.map-strip-telemetry')).toBeNull();
    expect(container.querySelector('.review-telemetry-footage')).not.toBeNull();
    expect(container.querySelector('.review-telemetry-map')).toBeNull();
  });

  it('shows live telemetry only on the map when placement is map', () => {
    const { container } = renderStage('map', true);
    expect(container.querySelector('.map-strip-telemetry')).toBeNull();
    expect(container.querySelector('.review-telemetry-footage')).toBeNull();
    const mapControls = screen.getByRole('group', { name: 'Map controls' });
    expect(mapControls.contains(screen.getByRole('group', { name: 'Live telemetry' }))).toBe(true);
  });

  it.for(['outside', 'footage', 'map'] as const)(
    'hides all live telemetry when showTelemetry is false in %s placement',
    (placement) => {
      const { container } = renderStage(placement, false);
      expect(container.querySelector('.map-strip-telemetry')).toBeNull();
      expect(container.querySelector('.review-telemetry-footage')).toBeNull();
      expect(container.querySelector('.review-telemetry-map')).toBeNull();
    },
  );

  it('shows altitude chip on footage when a recording has altitude without GPS', () => {
    render(
      <PlayerStage
        video={SESSION.video}
        sceneData={null}
        telemetrySource={{ alt: [42.4, 55.0] }}
        layout="split"
        mapOpen={false}
        videoRef={createRef<HTMLVideoElement>()}
        onScene={() => {}}
        onReplayFrame={() => {}}
        onPlayState={() => {}}
        notice={null}
        railWidth={null}
        onRailWidthChange={() => {}}
        pipRect={null}
        onPipRectChange={() => {}}
        showTelemetry
        telemetryPlacement="footage"
        frame={FRAME_ZERO}
      />,
    );
    expect(screen.getByLabelText('Altitude, 42 m')).toBeTruthy();
  });
});
