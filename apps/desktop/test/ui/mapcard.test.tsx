// @vitest-environment jsdom
import { useState } from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Scene } from 'drone-path-engine/renderer/scene';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { MapCard } from '../../ui/components/MapCard.js';
import { createDeferredScene } from './harness.js';

const fakeScene = vi.hoisted((): Scene => ({
  setFrame: vi.fn(() => Promise.resolve()),
  relayout: vi.fn(),
  update: vi.fn(() => Promise.resolve()),
  ready: Promise.resolve(),
  dispose: vi.fn(),
}));

const slots = vi.hoisted(() => ({ scene: fakeScene }));
const replayCamera = vi.hoisted(() => ({ select: vi.fn(), adjust: vi.fn(), reset: vi.fn() }));

vi.mock('../../ui/components/MapIsland.js', async () => {
  const { slotMapIslandMock } = await import('./harness.js');
  return slotMapIslandMock(() => slots.scene);
});

const setStartingHeight = vi.hoisted(() => vi.fn());
const replayIsland = vi.hoisted(() => vi.fn());

vi.mock('../../ui/components/ReplayIsland.js', () => ({
  ReplayIsland: ({ onReady, onFailure }: {
    onReady: (camera: typeof replayCamera, buildings: null, setHeight: typeof setStartingHeight) => void;
    onFailure: () => void;
  }) => {
    const ready = () => onReady(replayCamera, null, setStartingHeight);
    replayIsland({ onReady, onFailure, ready });
    return (
      <>
        <button type="button" onClick={ready}>Ready replay</button>
        <button type="button" onClick={onFailure}>Fail replay</button>
      </>
    );
  },
}));

const DATA = {} as SceneData;

beforeEach(() => {
  slots.scene = fakeScene;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderCard(layout: 'split' | 'overlay') {
  return render(<MapCard data={DATA} onScene={() => {}} layout={layout} />);
}

describe('MapCard', () => {
  it.for(['split', 'overlay'] as const)(
    'renders a bare map with no card copy in the %s layout (#157)',
    (layout) => {
      renderCard(layout);
      expect(screen.queryByRole('heading')).toBeNull();
      expect(screen.queryByText('Flight map')).toBeNull();
      expect(screen.queryByText('Satellite · Overview')).toBeNull();
      expect(screen.queryByText('Current position')).toBeNull();
      expect(screen.queryByText('Map and video share the same playhead.')).toBeNull();
    },
  );

  it('renders the map tag for the overlay layout', () => {
    renderCard('overlay');
    expect(screen.getByText('Map')).toBeTruthy();
  });

  it.for(['split', 'overlay'] as const)('carries no synced wording in the %s layout', (layout) => {
    renderCard(layout);
    expect(screen.queryByText('Synced')).toBeNull();
    expect(screen.queryByText('Map · synced')).toBeNull();
  });

  it('switches layout classes without remounting the map island', () => {
    const { rerender, container } = renderCard('split');
    const card = container.querySelector('.map-card') as HTMLElement;
    expect(card.className).toContain('map-card-split');
    const island = screen.getByTestId('map-island');
    rerender(<MapCard data={DATA} onScene={() => {}} layout="overlay" />);
    expect(card.className).toContain('map-card-overlay');
    expect(screen.getByTestId('map-island')).toBe(island);
    expect(vi.mocked(fakeScene.setFrame)).not.toHaveBeenCalled();
  });
});

describe('MapCard replay', () => {
  const noop = () => {};

  function ReplayCard() {
    const heightControl = useState<number | null>(null);
    return (
      <MapCard data={DATA} onScene={noop} layout="split" onReplayFrame={noop} replayHeightControl={heightControl} />
    );
  }

  function renderReplay() {
    return render(<ReplayCard />);
  }

  it('loads 3D on request and keeps the 2D island mounted across switches', async () => {
    renderReplay();
    const island = screen.getByTestId('map-island');
    expect(screen.queryByText('Ready replay')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    expect(screen.getByText('Loading 3D map…')).toBeTruthy();
    fireEvent.click(screen.getByText('Ready replay'));
    expect(screen.getByText('Estimated altitude · 0 m at first fix')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '2D' }));
    expect(screen.getByTestId('map-island')).toBe(island);
    expect(screen.queryByText('Ready replay')).toBeNull();
    await act(async () => {});
  });

  it('applies a starting height without replacing the scene and restores the estimate on request', async () => {
    renderReplay();
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    fireEvent.click(screen.getByText('Ready replay'));
    const ready = replayIsland.mock.lastCall![0].onReady;
    const estimate = 'Estimated altitude · 0 m at first fix';
    const entry = 'Drone height above ground at first GPS fix (m)';
    fireEvent.click(screen.getByText(estimate));
    const input = screen.getByLabelText(entry);
    const form = input.closest('form')!;
    fireEvent.change(input, { target: { value: '-2' } });
    fireEvent.submit(form);
    expect(screen.getByText(estimate)).toBeTruthy();
    expect(setStartingHeight).toHaveBeenCalledExactlyOnceWith(0);
    fireEvent.change(input, { target: { value: '17.5' } });
    fireEvent.submit(form);
    expect(screen.getByText('Starting height set · 17.5 m')).toBeTruthy();
    expect(setStartingHeight).toHaveBeenLastCalledWith(17.5);
    expect(replayIsland.mock.lastCall![0].onReady).toBe(ready);

    fireEvent.click(screen.getByRole('button', { name: '2D' }));
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    fireEvent.click(screen.getByText('Ready replay'));
    expect(screen.getByText('Starting height set · 17.5 m')).toBeTruthy();
    expect(setStartingHeight).toHaveBeenLastCalledWith(17.5);

    fireEvent.click(screen.getByText('Starting height set · 17.5 m'));
    const revisedInput = screen.getByRole<HTMLInputElement>('spinbutton', { name: entry });
    fireEvent.change(revisedInput, { target: { value: '1e40' } });
    expect(revisedInput.validity.rangeOverflow).toBe(true);
    fireEvent.submit(revisedInput.closest('form')!);
    expect(screen.getByText('Starting height set · 17.5 m')).toBeTruthy();
    expect(setStartingHeight).toHaveBeenLastCalledWith(17.5);
    fireEvent.change(revisedInput, { target: { value: '0' } });
    fireEvent.submit(revisedInput.closest('form')!);
    expect(screen.getByText('Starting height set · 0 m')).toBeTruthy();
    expect(setStartingHeight).toHaveBeenLastCalledWith(0);
    fireEvent.click(screen.getByText('Starting height set · 0 m'));
    fireEvent.click(screen.getByRole('button', { name: 'Use estimate' }));
    expect(screen.getByText(estimate)).toBeTruthy();
    await act(async () => {});
  });

  it('shows 2D until the replacement scene is ready and ignores obsolete callbacks', async () => {
    const onReplayFrame = vi.fn();
    const onScene = vi.fn();
    const card = (data: SceneData) => (
      <MapCard
        data={data}
        onScene={onScene}
        layout="split"
        onReplayFrame={onReplayFrame}
        replayHeightControl={[null, vi.fn()]}
      />
    );
    const { rerender } = render(card(DATA));
    const island = screen.getByTestId('map-island');
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    const first = replayIsland.mock.lastCall![0];
    fireEvent.click(screen.getByText('Ready replay'));
    expect(replayIsland.mock.lastCall![0].onReady).toBe(first.onReady);
    expect(replayIsland.mock.lastCall![0].onFailure).toBe(first.onFailure);
    expect(island.parentElement?.style.visibility).toBe('hidden');

    rerender(card({ ...DATA, trailColor: '#ffffff' }));
    const replacement = replayIsland.mock.lastCall![0];
    expect(replacement.onReady).not.toBe(first.onReady);
    expect(island.parentElement?.style.visibility).toBe('');
    expect(screen.getByText('Loading 3D map…')).toBeTruthy();
    expect(screen.queryByText('Estimated altitude · 0 m at first fix')).toBeNull();

    act(() => {
      first.ready();
      first.onFailure();
    });
    expect(screen.getByText('Loading 3D map…')).toBeTruthy();
    expect(island.parentElement?.style.visibility).toBe('');

    fireEvent.click(screen.getByText('Ready replay'));
    act(() => first.ready());
    expect(screen.getByText('Estimated altitude · 0 m at first fix')).toBeTruthy();
    expect(island.parentElement?.style.visibility).toBe('hidden');
    await act(async () => {});
  });

  it('returns to 2D with a status when the replay fails', async () => {
    renderReplay();
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    fireEvent.click(screen.getByText('Fail replay'));
    expect(screen.getByText('3D map unavailable. Showing 2D.')).toBeTruthy();
    expect(screen.getByRole('button', { name: '2D' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('Fail replay')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Camera mode' })).toBeNull();
    await act(async () => {});
  });

  it('shows camera controls only after 3D is ready and sends mode, adjustment and reset commands', async () => {
    renderReplay();
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    expect(screen.queryByRole('group', { name: 'Camera mode' })).toBeNull();
    fireEvent.click(screen.getByText('Ready replay'));
    const follow = screen.getByRole('button', { name: 'Follow' });
    expect(screen.getByRole('button', { name: 'Overview' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(follow);
    expect(follow.getAttribute('aria-pressed')).toBe('true');
    expect(replayCamera.select).toHaveBeenCalledWith('follow');
    fireEvent.click(screen.getByLabelText('Adjust camera'));
    fireEvent.click(screen.getByRole('button', { name: 'Orbit right' }));
    expect(replayCamera.adjust).toHaveBeenCalledWith('bearing', 1);
    fireEvent.click(screen.getByRole('button', { name: 'Reset camera' }));
    expect(replayCamera.reset).toHaveBeenCalledOnce();
    expect(follow.getAttribute('aria-pressed')).toBe('true');
    await act(async () => {});
  });
});

describe('MapCard empty variant', () => {
  it.for(['split', 'overlay'] as const)(
    'reads the quiet placeholder with no island in the %s layout',
    (layout) => {
      render(<MapCard data={null} layout={layout} />);
      expect(screen.getByText('No flight path yet.')).toBeTruthy();
      expect(screen.queryByTestId('map-island')).toBeNull();
      const card = document.querySelector('.map-card') as HTMLElement;
      expect(card.className).toBe(`map-card map-card-${layout}`);
    },
  );

  it('mounts the island as soon as a scene exists', () => {
    const { rerender } = render(<MapCard data={null} layout="split" />);
    expect(screen.queryByTestId('map-island')).toBeNull();
    rerender(<MapCard data={DATA} onScene={() => {}} layout="split" />);
    expect(screen.getByTestId('map-island')).toBeTruthy();
    expect(screen.queryByText('No flight path yet.')).toBeNull();
  });
});

describe('MapCard map-loading busy state', () => {
  it.for(['split', 'overlay'] as const)(
    'shows the text busy state until the map settles in the %s layout',
    async (layout) => {
      const { scene, resolveReady } = createDeferredScene();
      slots.scene = scene;
      render(<MapCard data={DATA} onScene={() => {}} layout={layout} />);
      const busy = screen.getByRole('status');
      expect(busy.textContent).toBe('Preparing map…');
      await act(async () => {
        resolveReady();
      });
      expect(screen.queryByText('Preparing map…')).toBeNull();
    },
  );

  it('stays busy across layout swaps until the map settles', async () => {
    const { scene, resolveReady } = createDeferredScene();
    slots.scene = scene;
    const { rerender } = render(<MapCard data={DATA} onScene={() => {}} layout="split" />);
    expect(screen.getByText('Preparing map…')).toBeTruthy();
    rerender(<MapCard data={DATA} onScene={() => {}} layout="overlay" />);
    expect(screen.getByText('Preparing map…')).toBeTruthy();
    await act(async () => {
      resolveReady();
    });
    expect(screen.queryByText('Preparing map…')).toBeNull();
  });

  it.for(['split', 'overlay'] as const)(
    'shows no busy state on the quiet placeholder in the %s layout',
    (layout) => {
      render(<MapCard data={null} layout={layout} />);
      expect(screen.queryByText('Preparing map…')).toBeNull();
      expect(screen.queryByRole('status')).toBeNull();
    },
  );
});

describe('MapCard chip strip (#236)', () => {
  it.for(['split', 'overlay'] as const)(
    'mounts the strip outside the map area in the %s layout',
    (layout) => {
      const { container } = render(<MapCard data={DATA} onScene={() => {}} layout={layout} />);
      const card = container.querySelector('.map-card') as HTMLElement;
      const map = card.querySelector('.map-card-map') as HTMLElement;
      const strip = card.querySelector('.map-card-strip') as HTMLElement;
      expect(map).toBeTruthy();
      expect(strip).toBeTruthy();
      expect(map.nextElementSibling).toBe(strip);
    },
  );

  it('keeps the island in the map area and the busy label on the card', () => {
    const { container } = render(<MapCard data={DATA} onScene={() => {}} layout="split" />);
    const card = container.querySelector('.map-card') as HTMLElement;
    expect(card.querySelector('.map-card-map [data-testid="map-island"]')).toBeTruthy();
    expect(card.querySelector('.busy-status')?.parentElement).toBe(card);
  });

  it('renders no strip on the quiet placeholder', () => {
    const { container } = render(<MapCard data={null} layout="split" />);
    expect(container.querySelector('.map-card-strip')).toBeNull();
    expect(container.querySelector('.map-card-map')).toBeNull();
  });

  it('keeps one strip and its readout host alive across layout swaps for the scene', () => {
    const { container, rerender } = render(
      <MapCard data={DATA} onScene={() => {}} layout="split" />,
    );
    const strip = container.querySelector('.map-card-strip');
    const readouts = container.querySelector('.map-strip-readouts');
    rerender(<MapCard data={DATA} onScene={() => {}} layout="overlay" />);
    expect(container.querySelector('.map-card-strip')).toBe(strip);
    expect(container.querySelector('.map-strip-readouts')).toBe(readouts);
  });
});

describe('MapCard zoom column (#270, #272)', () => {
  const ZOOM_DATA = { zoom: 14 } as SceneData;
  const CONTROLS = { zoom: 14, style: 'satellite' as const, onStep: () => {} };

  it('mounts the bare stepper inside the strip below the map in split view', () => {
    const { container } = render(
      <MapCard data={ZOOM_DATA} onScene={() => {}} layout="split" zoomControls={CONTROLS} />,
    );
    const card = container.querySelector('.map-card') as HTMLElement;
    const map = card.querySelector('.map-card-map') as HTMLElement;
    const strip = card.querySelector('.map-card-strip') as HTMLElement;
    expect(strip).toBeTruthy();
    expect(map.nextElementSibling).toBe(strip);
    expect(container.querySelector('.map-card-zoom')).toBeNull();
    const zoomColumn = strip.querySelector('.map-strip-zoom') as HTMLElement;
    expect(zoomColumn.querySelector('.map-zoom-stepper')).toBeTruthy();
    expect(zoomColumn.querySelector('.label')?.textContent).toBe('Zoom');
    expect(screen.getByRole('group', { name: 'Zoom level' })).toBeTruthy();
  });

  it('renders the zoom readout but no stepper in the compact PiP card (#287)', () => {
    const { container } = render(
      <MapCard data={ZOOM_DATA} onScene={() => {}} layout="overlay" zoomControls={CONTROLS} />,
    );
    const zoomColumn = container.querySelector('.map-strip-zoom') as HTMLElement;
    expect(zoomColumn.querySelector('.map-zoom-level')).toBeTruthy();
    expect(zoomColumn.querySelector('.map-zoom-stepper')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Zoom level' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zoom out' })).toBeNull();
  });

  it('steps through the supplied zoom controls', () => {
    const onStep = vi.fn();
    render(
      <MapCard
        data={ZOOM_DATA}
        onScene={() => {}}
        layout="split"
        zoomControls={{ ...CONTROLS, onStep }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(onStep).toHaveBeenNthCalledWith(1, 1);
    expect(onStep).toHaveBeenNthCalledWith(2, -1);
  });

  it('renders the readout host but no zoom column without zoom controls', () => {
    const { container } = render(<MapCard data={DATA} onScene={() => {}} layout="split" />);
    expect(container.querySelector('.map-strip-zoom')).toBeNull();
    expect(container.querySelector('.map-strip-readouts')).toBeTruthy();
  });
});

describe('MapCard style contract (#236)', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const cssText = fs.readFileSync(path.join(root, 'ui', 'app', 'globals.css'), 'utf8');

  it('keeps the readouts in one bottom strip outside the map image', () => {
    expect(cssText).toMatch(/\.map-card \{[^}]*flex-direction: column/);
    expect(cssText).toMatch(/\.map-card-map \{[^}]*flex: 1 1 auto/);
    expect(cssText).toMatch(/\.map-card-strip \{[^}]*flex: none/);
    // The strip never hides (#272): disabled chips keep their column and read "--".
    expect(cssText).not.toContain('.map-card-strip:empty');
  });

  it('stacks the strip labels above dimmable values', () => {
    expect(cssText).toMatch(/\.map-readout \.label,[^}]*font-size: var\(--type-label\)/);
    expect(cssText).toMatch(/\.map-readout \.value \{[^}]*font-size: var\(--type-readout-emphasis\)/);
    expect(cssText).toMatch(/\.map-readout-off \.value,\s*\.readout\.readout-off \{[^}]*color: var\(--text-3\)/);
  });

  it('aligns labels and values on two shared grid rows (#272 feedback)', () => {
    // One two-row grid: labels share a line and values and the stepper share
    // one baseline; the scene cells join the rows through display: contents.
    expect(cssText).toMatch(/\.map-card-strip \{[^}]*display: grid/);
    expect(cssText).toMatch(/\.map-card-strip \{[^}]*align-items: baseline/);
    expect(cssText).toMatch(/\.map-strip-readouts,[^}]*display: contents/);
    expect(cssText).toMatch(/\.map-readout \.label,[^}]*grid-row: 1/);
    expect(cssText).toMatch(/\.map-readout \.value \{[^}]*grid-row: 2/);
    expect(cssText).toMatch(/#chip-speed \.label,[^}]*grid-column: 1/);
    expect(cssText).toMatch(/#chip-alt \.label,[^}]*grid-column: 2/);
    expect(cssText).toMatch(/\.map-strip-zoom \.map-zoom-stepper \{[^}]*grid-row: 2/);
  });

  it('keeps every value-line box on one 30px baseline (#272 feedback)', () => {
    // The value and the stepper buttons share identical 30px line boxes in
    // plain inline flow, so the glyphs sit on one text baseline by
    // construction — no flex baseline synthesis to drift.
    expect(cssText).toMatch(/\.map-readout \.value \{[^}]*line-height: 30px/);
    expect(cssText).toMatch(/\.map-zoom-stepper \{[^}]*line-height: 30px/);
    expect(cssText).toMatch(/\.map-zoom-stepper button \{[^}]*line-height: 30px/);
    expect(cssText).toMatch(/\.map-zoom-stepper button \{[^}]*display: inline-block/);
  });

  it('scales the strip micro-labels down in the compact card', () => {
    expect(cssText).toMatch(/\.map-card-overlay \.map-readout \.label,[^}]*font-size: 9px/);
    expect(cssText).toMatch(/\.map-card-overlay \.map-readout \.value \{[^}]*font-size: 12px/);
    expect(cssText).toMatch(/\.map-card-overlay \.map-readout \.unit \{[^}]*font-size: 9px/);
  });

  it('keeps the zoom readout column in the compact strip (#287)', () => {
    // The PiP strip keeps the Zoom column down to its readout: a third grid
    // column, placed like the values and scaled to the compact value line.
    expect(cssText).toMatch(
      /\.map-card-overlay \.map-card-strip \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\) auto/,
    );
    expect(cssText).toMatch(/\.map-strip-zoom > \.map-zoom-level \{[^}]*grid-row: 2/);
    expect(cssText).toMatch(
      /\.map-card-overlay \.map-strip-zoom > \.map-zoom-level \{[^}]*font-size: 12px[^}]*line-height: 20px/,
    );
  });

  it('keeps the zoom stepper bare with no pill container or borders (#272)', () => {
    expect(cssText).not.toContain('.map-zoom-pill');
    expect(cssText).not.toContain('.map-card-zoom');
    const group = /\.map-zoom-stepper \{([^}]*)\}/.exec(cssText)?.[1] ?? '';
    expect(group).not.toContain('border');
    expect(group).not.toContain('background');
    const buttons = /\.map-zoom-stepper button \{([^}]*)\}/.exec(cssText)?.[1] ?? '';
    expect(buttons).toContain('border: 0');
    expect(buttons).toContain('background: transparent');
  });

  it('renders the compact attribution flush on the map bottom row', () => {
    const rule = /\.map-card\.map-card-overlay #attr \{([^}]*)\}/.exec(cssText)?.[1] ?? '';
    expect(rule).toContain('white-space: nowrap');
    expect(rule).toContain('text-overflow: ellipsis');
    // Flush against the map's bottom edge; the scale bar keeps the bottom-left
    // corner and the credit clears it by width, never by lifting off the edge.
    expect(rule).toContain('bottom: 0');
    expect(rule).not.toContain('bottom: 32px');
    expect(rule).toContain('max-width: calc(100% - 128px)');
    expect(rule).toContain('pointer-events: auto');
    expect(cssText).toMatch(/\.map-card\.map-card-overlay #attr a \{[^}]*pointer-events: none/);
  });

  it('keeps media status clear of the split and PiP map markers', () => {
    const rule = /\.map-card > \.busy-status \{([^}]*)\}/.exec(cssText)?.[1] ?? '';
    expect(rule).toContain('z-index: 1300');
    expect(cssText).toMatch(/\.pane-video > \.busy-status \{[^}]*bottom: calc\(50% \+ 56px\)/);
    expect(cssText).toMatch(/\.map-card-overlay > \.busy-status \{[^}]*top: 34px/);
    expect(cssText).toMatch(/\.map-card-overlay > \.busy-status \{[^}]*bottom: auto/);
  });
});
