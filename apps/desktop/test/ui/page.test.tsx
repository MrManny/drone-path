// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { StructuredError } from '../../shared/errors.js';
import type { ArchiveQueryResult, IpcAck, PickOutputResult, PickResult } from '../../shared/ipc.js';
import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { RenderConfig } from 'drone-path-engine/config';
import type { PrepareProgress } from 'drone-path-engine/pipeline';
import type { Scene } from 'drone-path-engine/renderer/scene';
import Page from '../../ui/app/page.js';
import { SESSION, flushRaf, installRafStub, installResizeObserverStub } from './harness.js';
import { desktopStyles as cssText, mountDesktopStyles } from './stylesheet.js';

vi.mock('../../shared/desktop-i18n/generated/loaders.js', () => ({
  localeLoaders: {
    de: async () => ({
      catalog: {
        'app.title': 'Deutscher Fenstertitel',
        'archiveWorkspace.openSingleFile': 'Datei öffnen…',
        'settings.title': 'Einstellungen',
        'settings.language': 'Sprache',
        'settings.system': 'Systemstandard',
      },
    }),
  },
}));

vi.mock('../../ui/components/MapIsland.js', async () => {
  const { createFakeScene, delayedMapIslandMock } = await import('./harness.js');
  return delayedMapIslandMock(createFakeScene());
});

vi.mock('drone-path-engine/renderer/boot', async () => {
  const { createFakeScene } = await import('./harness.js');
  return {
    bootScene: (): Scene => createFakeScene(),
  };
});

vi.mock('leaflet', () => ({ default: {} }));

vi.mock('../../ui/components/ExportPreview.js', async () => {
  const { stubExportPreviewMock } = await import('./harness.js');
  return stubExportPreviewMock();
});

beforeAll(() => {
  const stylesheet = mountDesktopStyles();
  return () => stylesheet.remove();
});

function installBridge() {
  const pending: Array<(result: PickResult) => void> = [];
  const listeners: {
    preparing?: () => void;
    progress?: (progress: PrepareProgress) => void;
    updateReady?: () => void;
    restartFailed?: (failure: StructuredError) => void;
  } = {};
  const bridge = {
    getLanguage: vi.fn(async () => ({ preference: null as string | null, locale: 'en' })),
    saveLanguage: vi.fn(async (preference: string | null) => ({
      ok: true,
      preference,
      locale: preference ?? 'en',
    })),
    getSettings: vi.fn(async () => DEFAULT_CONFIG),
    saveSettings: vi.fn(async () => ({ ok: true })),
    getSession: vi.fn(async () => SESSION),
    pickRecording: vi.fn(
      () =>
        new Promise<PickResult>((resolve) => {
          pending.push(resolve);
        }),
    ),
    onPreparing: vi.fn((cb: () => void) => {
      listeners.preparing = cb;
      return () => {
        listeners.preparing = undefined;
      };
    }),
    onPrepareProgress: vi.fn((cb: (progress: PrepareProgress) => void) => {
      listeners.progress = cb;
      return () => {
        listeners.progress = undefined;
      };
    }),
    onUpdateReady: vi.fn((cb: () => void) => {
      listeners.updateReady = cb;
      return () => {
        listeners.updateReady = undefined;
      };
    }),
    onUpdateRestartFailed: vi.fn((cb: (failure: StructuredError) => void) => {
      listeners.restartFailed = cb;
      return () => {
        listeners.restartFailed = undefined;
      };
    }),
    getUpdateState: vi.fn(async () => ({ ready: false })),
    restartToUpdate: vi.fn(async (): Promise<IpcAck> => ({ ok: true })),
    pickExportOutput: vi.fn(async (): Promise<PickOutputResult> => ({ ok: false, canceled: true })),
    startExport: vi.fn(async () => ({ ok: true })),
    pickTrackOutput: vi.fn(async (): Promise<PickOutputResult> => ({ ok: false, canceled: true })),
    saveTrack: vi.fn(async () => ({ ok: true })),
    closeWindow: vi.fn(async () => {}),
  };
  (window as { dronepath?: unknown }).dronepath = bridge;
  return {
    bridge,
    prepare: () => {
      act(() => {
        listeners.preparing?.();
      });
    },
    report: (progress: PrepareProgress) => {
      act(() => {
        listeners.progress?.(progress);
      });
    },
    updateReady: () => {
      act(() => {
        listeners.updateReady?.();
      });
    },
    restartFailed: () => {
      act(() => {
        listeners.restartFailed?.({ code: 'UPDATE_RESTART_FAILED', detail: 'restart failed' });
      });
    },
    settle: async (result: PickResult) => {
      const resolve = pending.shift();
      if (!resolve) throw new Error('no pick is waiting for a reply');
      await act(async () => {
        resolve(result);
      });
    },
  };
}

function openSingleFileButton(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Open file…' });
}

const MAP_LAYOUT_OPTIONS = ['Beside video', 'Picture-in-picture', 'Hidden'];

function menuItem(name: string): HTMLButtonElement {
  if (MAP_LAYOUT_OPTIONS.includes(name)) {
    return within(screen.getByRole('menu', { name: 'Map layout' })).getByRole('menuitemradio', { name });
  }
  return within(screen.getByRole('menu')).getByRole<HTMLButtonElement>('menuitem', { name });
}

const MENU_OF_ITEM: Record<string, 'File' | 'View' | 'Help'> = {
  'Open…': 'File',
  'Open folder…': 'File',
  'Export map video…': 'File',
  'Export telemetry…': 'File',
  'Map appearance…': 'View',
  Exit: 'File',
  'Picture-in-picture': 'View',
  'Beside video': 'View',
  Hidden: 'View',
  'User manual': 'Help',
  About: 'Help',
};

function clickMenuItem(name: string): void {
  fireEvent.click(screen.getByRole('menuitem', { name: MENU_OF_ITEM[name] }));
  if (MAP_LAYOUT_OPTIONS.includes(name)) fireEvent.click(menuItem('Map layout'));
  fireEvent.click(menuItem(name));
}

function openWorkspace() {
  render(<Page />);
  return openSingleFileButton();
}

async function commitLoaded(harness: ReturnType<typeof installBridge>) {
  fireEvent.click(openSingleFileButton());
  harness.prepare();
  await harness.settle({ ok: true });
  await waitFor(() => expect(document.querySelector('.pane-video video')).not.toBeNull());
  return harness;
}

beforeEach(() => {
  installRafStub();
  installResizeObserverStub();
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  delete (window as { dronepath?: unknown }).dronepath;
});

describe('the cold-start explorer at launch', () => {
  it('lands in the two-pane explorer with onboarding controls and ArchiveMap', () => {
    installBridge();
    openWorkspace();
    expect(document.querySelector('.menu-bar')).not.toBeNull();
    expect(document.querySelector('.workspace-header')).not.toBeNull();
    expect(document.querySelector('.archive-sidebar')).not.toBeNull();
    expect(screen.getByRole('region', { name: 'Archive flight map' })).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(document.querySelector('.status-bar')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Start your flight archive' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add folder…' }).className).toContain('primary');
    expect(openSingleFileButton()).toBeTruthy();
    expect(document.querySelectorAll('button.primary')).toHaveLength(1);
    fireEvent.click(screen.getByRole('menuitem', { name: 'File' }));
    expect(menuItem('Open…').getAttribute('aria-disabled')).toBeNull();
    expect(menuItem('Open folder…').getAttribute('aria-disabled')).toBeNull();
    expect(menuItem('Export map video…').getAttribute('aria-disabled')).toBe('true');
    expect(menuItem('Export telemetry…').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('menuitem', { name: 'View' }));
    expect(menuItem('Map appearance…').getAttribute('aria-disabled')).toBeNull();
    expect(menuItem('Map layout').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Help' }));
    expect(menuItem('User manual').getAttribute('aria-disabled')).toBeNull();
    expect(screen.queryByText('No recording loaded')).toBeNull();
    expect(screen.queryByText(/SRT sidecar/)).toBeNull();
    expect(screen.queryByText(/Recording ·/)).toBeNull();
  });

  it('opens the Map appearance dialog with no recording loaded (#236)', () => {
    installBridge();
    openWorkspace();
    clickMenuItem('Map appearance…');
    const dialog = screen.getByRole('dialog', { name: 'Map appearance' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(
      screen.getByText('Example flight — open a recording to preview yours'),
    ).toBeTruthy();
  });

  it('shows no busy status while the native picker is open', () => {
    const harness = installBridge();
    fireEvent.click(openWorkspace());
    expect(harness.bridge.pickRecording).toHaveBeenCalledTimes(1);
    expect(openSingleFileButton().disabled).toBe(false);
    expect(screen.queryByText('Preparing…')).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows Preparing… only after the shell reports a valid file', async () => {
    const harness = installBridge();
    fireEvent.click(openWorkspace());
    expect(screen.queryByText('Preparing…')).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
    harness.prepare();
    expect(screen.getByText('Reading the recording…')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Preparing…' }).disabled).toBe(true);
    await harness.settle({ ok: true });
  });

  it('tracks the preparation progress on the loading bar with no warm-up copy', async () => {
    const harness = installBridge();
    fireEvent.click(openWorkspace());
    harness.prepare();
    harness.report({ stage: 'telemetry', done: 1, total: 3 });
    expect(screen.getByText('Loading telemetry…')).toBeTruthy();
    expect(
      screen.getByRole('progressbar', { name: 'Preparation progress' }).getAttribute('aria-valuenow'),
    ).toBe('33');
    harness.report({ stage: 'plan', done: 2, total: 3 });
    expect(screen.getByText('Setting up the map…')).toBeTruthy();
    expect(
      screen.getByRole('progressbar', { name: 'Preparation progress' }).getAttribute('aria-valuenow'),
    ).toBe('67');
    expect(screen.queryByText(/Warming tiles/)).toBeNull();
    await harness.settle({ ok: true });
  });

  it('keeps the active map mode checked as Review changes layout', async () => {
    const harness = installBridge();
    openWorkspace();
    await commitLoaded(harness);
    expect(screen.queryByRole('button', { name: 'Map' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Picture-in-picture' })).toBeNull();

    const assertMode = (mode: string) => {
      const viewMenu = screen.getByRole('menuitem', { name: 'View' });
      fireEvent.click(viewMenu);
      expect(screen.getByRole('menuitem', { name: 'Map layout', description: mode })).toBeTruthy();
      fireEvent.mouseEnter(menuItem('Map layout'));
      expect(screen.getByRole('menuitemradio', { checked: true })).toBe(menuItem(mode));
      fireEvent.click(viewMenu);
    };

    const splitter = { name: 'Resize map pane' };
    assertMode('Beside video');
    expect(screen.getByRole('separator', splitter)).toBeTruthy();

    clickMenuItem('Hidden');
    assertMode('Hidden');
    expect(screen.queryByRole('separator', splitter)).toBeNull();
    expect(screen.queryByRole('button', { name: '2D' })).toBeNull();

    fireEvent.keyDown(window, { key: 'p' });
    assertMode('Picture-in-picture');
    expect(screen.getByRole('group', { name: 'Move PiP map' })).toBeTruthy();

    clickMenuItem('Beside video');
    assertMode('Beside video');
    expect(screen.getByRole('separator', splitter)).toBeTruthy();
  });

  it.for(['Hidden', 'Picture-in-picture'])('keeps %s selected when opening another recording', async (mode) => {
    const harness = installBridge();
    openWorkspace();
    await commitLoaded(harness);
    clickMenuItem(mode);

    const next = { ...SESSION, fileName: 'second.mp4', filePath: '/clips/second.mp4' };
    harness.bridge.getSession.mockResolvedValueOnce(next);
    clickMenuItem('Open…');
    await harness.settle({ ok: true });
    expect(await screen.findByRole('heading', { name: next.fileName })).toBeTruthy();

    fireEvent.click(screen.getByRole('menuitem', { name: 'View' }));
    fireEvent.mouseEnter(menuItem('Map layout'));
    expect(screen.getByRole('menuitemradio', { checked: true })).toBe(menuItem(mode));
    if (mode === 'Hidden') {
      expect(screen.queryByRole('button', { name: '2D' })).toBeNull();
    } else {
      expect(screen.getByRole('group', { name: 'Move PiP map' })).toBeTruthy();
    }
  });

  it('swaps the main pane to the player while keeping the sidepane mounted', async () => {
    const harness = installBridge();
    openWorkspace();
    const sidebar = document.querySelector('.archive-sidebar') as HTMLElement;
    await commitLoaded(harness);
    expect(document.querySelector('.archive-sidebar')).toBe(sidebar);
    expect(screen.queryByRole('region', { name: 'Archive flight map' })).toBeNull();
    expect(document.querySelector('.workspace')).not.toBeNull();
    expect(document.querySelector('.stage')).not.toBeNull();
    expect(document.querySelector('.transport')).not.toBeNull();
    expect(document.querySelector('.timeline')).not.toBeNull();
    expect(screen.getByText('Recording · 0:03')).toBeTruthy();
    expect(document.querySelector('.status-bar')).toBeNull();
  });

  it('ignores a second Open while the first pick is still running', async () => {
    const harness = installBridge();
    const open = openWorkspace();
    fireEvent.click(open);
    fireEvent.click(open);
    expect(harness.bridge.pickRecording).toHaveBeenCalledTimes(1);
    await harness.settle({ ok: false, canceled: true });
  });
});

describe('workspace row fitting (#234)', () => {
  // The fixed chrome rows must fit the app's 600px minimum window height
  // (app/main.mjs minHeight) with room left for the footage stage at every
  // timeline height, or rows clip and the window grows stray scrollbars.
  function allTokenPx(name: string): number[] {
    return [...cssText.matchAll(new RegExp(`${name}:\\s*(\\d+)px`, 'g'))].map((m) => Number(m[1]));
  }

  it('leaves stage headroom at the minimum window height', () => {
    const MIN_WINDOW_H = 600;
    const MIN_STAGE_H = 250;
    const menuH = 33; // .menu-bar: the 32px row plus its 1px hairline border
    const fixed = menuH + allTokenPx('--header-h')[0] + allTokenPx('--transport-h')[0];
    const timelines = allTokenPx('--timeline-h');
    expect(timelines.length).toBeGreaterThanOrEqual(2);
    for (const timelineH of timelines) {
      expect(fixed + timelineH + MIN_STAGE_H).toBeLessThanOrEqual(MIN_WINDOW_H);
    }
  });

  it('keeps the workspace unscrollable with the stage as the only flexible row', () => {
    expect(cssText).toMatch(/\.workspace\s*\{[^}]*height: 100vh/);
    for (const row of ['\\.menu-bar', '\\.workspace-header', '\\.transport', '\\.timeline']) {
      expect(cssText).toMatch(new RegExp(`${row}\\s*\\{[^}]*flex: none`));
    }
    expect(cssText).toMatch(/\.stage\s*\{[^}]*flex: 1 1 auto/);
    expect(cssText).not.toMatch(/\.status-(bar|item)\s*\{/);
  });
});

describe('keyboard before a recording loads', () => {
  it('opens the pick flow with Ctrl+O and toggles the flight pane during Review', async () => {
    const harness = installBridge();
    openWorkspace();
    const sidebar = document.querySelector('.archive-sidebar') as HTMLElement;
    fireEvent.click(screen.getByRole('button', { name: 'Collapse flights pane' }));
    fireEvent.keyDown(window, { key: 'o', ctrlKey: true });
    expect(harness.bridge.pickRecording).toHaveBeenCalledTimes(1);
    await harness.settle({ ok: true });
    expect(screen.getByText('Recording · 0:03')).toBeTruthy();
    expect(sidebar.hidden).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Expand flights pane' }));
    expect(sidebar.hidden).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse flights pane' }));
    expect(sidebar.hidden).toBe(true);
  });

  it.for([
    { name: 'Space', key: ' ' },
    { name: 'K', key: 'k' },
    { name: 'Left', key: 'ArrowLeft' },
    { name: 'Right', key: 'ArrowRight' },
    { name: 'Shift+Left', key: 'ArrowLeft', shiftKey: true },
    { name: 'Home', key: 'Home' },
    { name: 'End', key: 'End' },
    { name: 'P', key: 'p' },
    { name: '1', key: '1' },
    { name: '4', key: '4' },
  ])('lets the $name playback shortcut no-op', ({ key, shiftKey }) => {
    const harness = installBridge();
    openWorkspace();
    fireEvent.keyDown(window, { key, shiftKey });
    expect(harness.bridge.pickRecording).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.querySelector('.workspace')).not.toBeNull();
  });
});

describe('menu bar label navigation (#238)', () => {
  it('keeps the label arrows on the menu bar and away from the player shortcuts', async () => {
    const harness = installBridge();
    openWorkspace();
    await commitLoaded(harness);
    const [file, view] = [...document.querySelectorAll<HTMLButtonElement>('.menu-bar-label')];
    const scrubber = document.querySelector<HTMLInputElement>('.timeline input[type="range"]');
    const before = scrubber?.value ?? '0';
    file.focus();
    fireEvent.keyDown(file, { key: 'ArrowRight' });
    act(() => flushRaf());
    // The label focus move proves the menu bar won the window-capture race
    // against the player hotkeys; a frame step would rewrite the scrubber.
    expect(document.activeElement).toBe(view);
    expect(scrubber?.value ?? '0').toBe(before);
  });
});

describe('accent discipline', () => {
  it('wears the accent on the onboarding primary CTA alone before load and never in menus', async () => {
    const harness = installBridge();
    openWorkspace();
    expect(document.querySelectorAll('button.primary')).toHaveLength(1);
    expect(document.querySelector('button.primary')?.textContent).toContain('Add folder…');
    fireEvent.click(screen.getByRole('menuitem', { name: 'File' }));
    expect(document.querySelector('.menu-row.primary')).toBeNull();
    await commitLoaded(harness);
    expect(document.querySelector('.workspace button.dialog-primary')).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'File' }));
    expect(document.querySelector('.menu-row.primary')).toBeNull();
  });
});

describe('menu bar commands', () => {
  it('closes the app from File → Exit through the shell close path', () => {
    const harness = installBridge();
    openWorkspace();
    clickMenuItem('Exit');
    expect(harness.bridge.closeWindow).toHaveBeenCalledTimes(1);
  });

  it('does nothing on File → Exit outside the app shell', () => {
    openWorkspace();
    clickMenuItem('Exit');
    expect(document.querySelector('.workspace')).not.toBeNull();
    expect(document.querySelector('.menu-panel')).toBeNull();
  });

  it('opens the recording dialog from File → Open…', () => {
    const harness = installBridge();
    openWorkspace();
    clickMenuItem('Open…');
    expect(harness.bridge.pickRecording).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.menu-panel')).toBeNull();
  });

  it('opens the About dialog from Help → About and closes it on Escape', async () => {
    const { BUILD_VERSION } = await import('../../ui/lib/buildinfo/generated/buildinfo.js');
    openWorkspace();
    clickMenuItem('About');
    const dialog = screen.getByRole('dialog', { name: 'About' });
    const version = within(dialog).getByText(/^Version /).textContent ?? '';
    expect(version.startsWith(`Version ${BUILD_VERSION}`)).toBe(true);
    const link = within(dialog).getByRole('link', { name: 'MrManny/drone-path' });
    expect(link.getAttribute('href')).toBe('https://github.com/MrManny/drone-path');
    expect(link.getAttribute('target')).toBe('_blank');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'About' })).toBeNull();
    expect(document.querySelector('.workspace')).not.toBeNull();
  });

  it('reaches About through the Help mnemonic and the arrow keys', () => {
    openWorkspace();
    fireEvent.keyDown(window, { key: 'h', altKey: true });
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(screen.getByRole('dialog', { name: 'About' })).toBeTruthy();
  });

  it('returns focus to the menu label after closing a dialog opened from that menu', () => {
    openWorkspace();
    fireEvent.keyDown(window, { key: 'h', altKey: true });
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(screen.getByRole('dialog', { name: 'About' })).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'About' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Help' }));
  });
});

describe.each<{
  outcome: string;
  result: PickResult;
  text: string;
  role: 'status' | 'alert';
}>([
  {
    outcome: 'the picker is canceled',
    result: { ok: false, canceled: true },
    text: 'No recording picked.',
    role: 'status',
  },
  {
    outcome: 'the file is not a readable .mp4',
    result: {
      ok: false,
      code: 'NOT_READABLE_MP4',
      params: { name: 'win.ini' },
      detail: 'not a readable .mp4 file: C:\\Windows\\win.ini',
    },
    text: 'Could not open the recording: "win.ini" is not a readable .mp4 recording. Choose a different .mp4 file.',
    role: 'alert',
  },
  {
    outcome: 'the backend reports an unknown failure',
    result: { ok: false, code: 'UNKNOWN', detail: 'disk on fire' },
    text: 'Could not open the recording: Something went wrong. Try again.',
    role: 'alert',
  },
])('when $outcome', ({ result, text, role }) => {
  it('shows that outcome with the explorer intact and the CTA back in play', async () => {
    const harness = installBridge();
    const open = openWorkspace();
    fireEvent.click(open);
    await harness.settle(result);
    if (role === 'alert') {
      expect(screen.getByRole('alert').textContent).toContain(text);
    } else {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.queryByText('Preparing…')).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(openSingleFileButton().disabled).toBe(false);
    expect(openSingleFileButton().textContent).toContain('Open file…');
    expect(document.querySelectorAll('button.primary')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(text)).toBeNull();
    expect(openSingleFileButton().disabled).toBe(false);
  });
});

describe('Open flow over the player', () => {
  it('keeps the recording and offers a dismissible notice when Open fails', async () => {
    const harness = installBridge();
    openWorkspace();
    await commitLoaded(harness);

    clickMenuItem('Open…');
    await harness.settle({
      ok: false,
      code: 'NOT_READABLE_MP4',
      params: { name: 'win.ini' },
      detail: 'not a readable .mp4 file: C:\\Windows\\win.ini',
    });
    expect(screen.getByRole('alert').textContent).toContain(
      '"win.ini" is not a readable .mp4 recording.',
    );
    expect(document.querySelector('.workspace')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.querySelector('.workspace')).not.toBeNull();
  });
});

describe('settings persistence', () => {
  async function openPlayerWith(settings: RenderConfig) {
    const harness = installBridge();
    harness.bridge.getSettings.mockResolvedValue(settings);
    openWorkspace();
    await commitLoaded(harness);
    return harness;
  }

  it('seeds the Map appearance dialog from the persisted look', async () => {
    await openPlayerWith({ ...DEFAULT_CONFIG, style: 'topo', view: 'overview', zoomOut: 3 });
    clickMenuItem('Map appearance…');
    expect(screen.getByRole('button', { name: 'Topographic' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByRole('button', { name: 'Overview' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByLabelText<HTMLInputElement>('Frame padding').value).toBe('3');
    // Zoom is the exception: opening a recording resets it to auto-fit (#270).
    expect(
      (screen.getByRole<HTMLInputElement>('checkbox', { name: 'Auto-fit zoom' })).checked,
    ).toBe(true);
  });

  it('normalizes a stale stored zoom to one usable level on load (#271)', async () => {
    const harness = installBridge();
    harness.bridge.getSettings.mockResolvedValue({ ...DEFAULT_CONFIG, zoom: 25 });
    openWorkspace();
    await act(async () => {});
    clickMenuItem('Map appearance…');
    expect(screen.getByLabelText<HTMLInputElement>('Zoom level').value).toBe('19');
    expect(harness.bridge.saveSettings).not.toHaveBeenCalled();
  });

  it('persists every Map appearance change through the backend', async () => {
    const harness = await openPlayerWith(DEFAULT_CONFIG);
    expect(harness.bridge.saveSettings).not.toHaveBeenCalled();
    clickMenuItem('Map appearance…');
    fireEvent.click(screen.getByRole('button', { name: 'Topographic' }));
    expect(harness.bridge.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        style: 'topo',
        hud: { heading: true, alt: false, speed: false },
      }),
    );
  });

  it('persists an encoder change from the export modal through the backend', async () => {
    const harness = await openPlayerWith(DEFAULT_CONFIG);
    expect(harness.bridge.saveSettings).not.toHaveBeenCalled();
    clickMenuItem('Export map video…');
    fireEvent.change(screen.getByLabelText('Codec'), { target: { value: 'h265' } });
    expect(harness.bridge.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ codec: 'h265' }),
    );
  });
});

describe('map zoom reset on open (#270)', () => {
  it('prepares and opens a recording at auto-fit regardless of the previous pin', async () => {
    const harness = installBridge();
    harness.bridge.getSettings.mockResolvedValue({ ...DEFAULT_CONFIG, zoom: 12 });
    openWorkspace();
    // Let the persisted settings land, so the pick runs from a pinned zoom.
    await act(async () => {});
    await commitLoaded(harness);

    expect(harness.bridge.pickRecording).toHaveBeenCalledWith({
      settings: expect.objectContaining({ zoom: 0 }),
    });
    clickMenuItem('Map appearance…');
    expect(
      (screen.getByRole<HTMLInputElement>('checkbox', { name: 'Auto-fit zoom' })).checked,
    ).toBe(true);
  });

  it('keeps the zoom choice when the picker is canceled', async () => {
    const harness = installBridge();
    harness.bridge.getSettings.mockResolvedValue({ ...DEFAULT_CONFIG, zoom: 12 });
    openWorkspace();
    fireEvent.click(openSingleFileButton());
    await harness.settle({ ok: false, canceled: true });

    clickMenuItem('Map appearance…');
    expect(screen.getByLabelText<HTMLInputElement>('Zoom level').value).toBe('12');
  });
});

describe('update prompt', () => {
  function updateButton(): HTMLButtonElement {
    return screen.getByRole('button', { name: 'Update ready' });
  }

  it.each(['Archive', 'Review'])('shows readiness without interrupting %s', async (workspace) => {
    const harness = installBridge();
    const openFile = openWorkspace();
    if (workspace === 'Review') await commitLoaded(harness);
    const focused = workspace === 'Archive' ? openFile : screen.getByRole('menuitem', { name: 'File' });
    act(() => focused.focus());

    expect(screen.queryByRole('button', { name: 'Update ready' })).toBeNull();
    harness.updateReady();
    expect(updateButton().title).toBe('Update ready');
    expect(document.activeElement).toBe(focused);
    expect(screen.queryByRole('dialog', { name: 'Update' })).toBeNull();

    fireEvent.click(updateButton());
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Update' }));
    expect(screen.getByText('An update is ready').closest('[role="status"]')).toBeTruthy();
  });

  it('keeps Help open on arrival and leaves the update dialog closed after Help closes', async () => {
    const harness = installBridge();
    openWorkspace();
    await commitLoaded(harness);

    clickMenuItem('User manual');
    harness.updateReady();
    expect(screen.queryByRole('dialog', { name: 'Update' })).toBeNull();

    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Help' })).getAllByRole('button', { name: 'Close' })[0],
    );
    expect(screen.queryByRole('dialog', { name: 'Update' })).toBeNull();
    expect(updateButton()).toBeTruthy();
  });

  it('restarts into the update on request', async () => {
    const harness = installBridge();
    openWorkspace();
    harness.updateReady();
    fireEvent.click(updateButton());
    fireEvent.click(screen.getByRole('button', { name: 'Restart now' }));
    expect(harness.bridge.restartToUpdate).toHaveBeenCalledTimes(1);
  });

  it('offers the prompt again with the failure when the restart could not start', async () => {
    const harness = installBridge();
    harness.bridge.restartToUpdate.mockRejectedValueOnce(new Error('shell gone'));
    openWorkspace();
    harness.updateReady();
    fireEvent.click(updateButton());
    fireEvent.click(screen.getByRole('button', { name: 'Restart now' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Restart now' })).toBeTruthy());
    expect(screen.getByRole('alert').textContent).toContain(
      'The restart failed. Try again, or install the update when you quit.',
    );
    expect(screen.getByText('BACKEND_ERROR: shell gone')).toBeTruthy();
  });

  it.each(['Later', 'Close', 'Escape'])('returns focus and allows reopening after %s', (action) => {
    const harness = installBridge();
    openWorkspace();
    harness.updateReady();
    const button = updateButton();
    fireEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Update' });
    if (action === 'Escape') fireEvent.keyDown(dialog, { key: 'Escape' });
    else fireEvent.click(within(dialog).getByRole('button', { name: action }));

    expect(document.activeElement).toBe(button);
    harness.updateReady();
    expect(screen.queryByRole('dialog', { name: 'Update' })).toBeNull();
    fireEvent.click(button);
    expect(screen.getByRole('dialog', { name: 'Update' })).toBeTruthy();
  });

  it('locks even Escape while the restart runs', async () => {
    const harness = installBridge();
    harness.bridge.restartToUpdate.mockReturnValueOnce(new Promise<IpcAck>(() => {}));
    openWorkspace();
    harness.updateReady();
    fireEvent.click(updateButton());
    fireEvent.click(screen.getByRole('button', { name: 'Restart now' }));
    expect(screen.getByText('Restarting…').getAttribute('role')).toBe('status');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Restart now' }).disabled).toBe(true);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Update' })).toBeTruthy();
  });

  it('unlocks the prompt and reports the failure when the shell refuses to restart', async () => {
    const harness = installBridge();
    harness.bridge.restartToUpdate.mockResolvedValueOnce({
      ok: false,
      code: 'UPDATE_RESTART_FAILED',
      detail: 'no update',
    });
    openWorkspace();
    harness.updateReady();
    fireEvent.click(updateButton());
    fireEvent.click(screen.getByRole('button', { name: 'Restart now' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Restart now' })).toBeTruthy());
    expect(screen.getByRole('alert').textContent).toContain(
      'The restart failed. Try again, or install the update when you quit.',
    );
    expect(screen.getByText('no update')).toBeTruthy();
  });

  it('unlocks the prompt and reports the failure when the restart fails after the ack', async () => {
    const harness = installBridge();
    harness.bridge.restartToUpdate.mockReturnValueOnce(new Promise<IpcAck>(() => {}));
    openWorkspace();
    harness.updateReady();
    fireEvent.click(updateButton());
    fireEvent.click(screen.getByRole('button', { name: 'Restart now' }));
    harness.restartFailed();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Restart now' })).toBeTruthy());
    expect(screen.getByRole('alert').textContent).toContain(
      'The restart failed. Try again, or install the update when you quit.',
    );
    expect(screen.getByText('restart failed')).toBeTruthy();
  });

  it('ignores a duplicate restart failure for the same attempt and allows retrying', async () => {
    const harness = installBridge();
    let resolveRestart!: (ack: IpcAck) => void;
    harness.bridge.restartToUpdate.mockImplementationOnce(
      () =>
        new Promise<IpcAck>((resolve) => {
          resolveRestart = resolve;
        }),
    );
    openWorkspace();
    harness.updateReady();
    fireEvent.click(updateButton());
    fireEvent.click(screen.getByRole('button', { name: 'Restart now' }));
    harness.restartFailed();
    await act(async () => {
      resolveRestart({ ok: false, code: 'UPDATE_RESTART_FAILED', detail: 'duplicate error' });
    });

    expect(screen.getByText('restart failed')).toBeTruthy();
    expect(screen.queryByText('duplicate error')).toBeNull();

    // A subsequent retry can report its own failure cleanly.
    harness.bridge.restartToUpdate.mockResolvedValueOnce({
      ok: false,
      code: 'UPDATE_RESTART_FAILED',
      detail: 'retry failed',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Restart now' }));
    await waitFor(() => expect(screen.getByText('retry failed')).toBeTruthy());
  });

  it('picks up a download that finished before the subscription', async () => {
    const harness = installBridge();
    harness.bridge.getUpdateState.mockResolvedValueOnce({ ready: true });
    openWorkspace();
    await screen.findByRole('button', { name: 'Update ready' });
    expect(screen.queryByRole('dialog', { name: 'Update' })).toBeNull();
  });
});


describe('desktop language selector', () => {
  function openSettings() {
    fireEvent.click(screen.getByRole('menuitem', { name: 'View' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'App settings…' }));
  }

  it('updates the open dialog, the workspace, and the document language without a restart', async () => {
    const { bridge } = installBridge();
    render(<Page />);

    openSettings();
    const language = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Language' });
    expect(language.value).toBe('');
    expect(within(language).getByRole('option', { name: 'Deutsch' })).toBeTruthy();
    fireEvent.change(language, { target: { value: 'de' } });

    const settings = await screen.findByRole('dialog', { name: 'Einstellungen' });
    const localized = within(settings).getByRole<HTMLSelectElement>('combobox', { name: 'Sprache' });
    expect(localized.value).toBe('de');
    expect(bridge.saveLanguage).toHaveBeenCalledWith('de');
    expect(screen.getByRole('button', { name: 'Datei öffnen…' })).toBeTruthy();
    await waitFor(() => {
      expect(document.documentElement.lang).toBe('de');
      expect(document.title).toBe('Deutscher Fenstertitel');
    });

    fireEvent.change(localized, { target: { value: '' } });
    expect(await screen.findByRole('dialog', { name: 'Settings' })).toBeTruthy();
    expect(bridge.saveLanguage).toHaveBeenLastCalledWith(null);
  });

  it('loads the effective system language and keeps it if saving fails', async () => {
    const { bridge } = installBridge();
    bridge.getLanguage.mockResolvedValue({ preference: null, locale: 'de' });
    bridge.saveLanguage.mockResolvedValue({ ok: false, preference: null, locale: 'de' });
    render(<Page />);
    expect(await screen.findByRole('button', { name: 'Datei öffnen…' })).toBeTruthy();

    openSettings();
    const language = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Sprache' });
    expect(language.value).toBe('');
    fireEvent.change(language, { target: { value: 'en' } });
    expect((await screen.findByRole('alert')).textContent).toContain('The language setting could not be saved.');
    expect(language.value).toBe('');
    expect(document.documentElement.lang).toBe('de');
  });
});

describe('initial getSettings race guard (#313)', () => {
  it('does not overwrite an earlier user settings edit when getSettings resolves late', async () => {
    let resolveSettings: (config: RenderConfig) => void = () => {};
    const harness = installBridge();
    harness.bridge.getSettings.mockImplementation(
      () =>
        new Promise<RenderConfig>((resolve) => {
          resolveSettings = resolve;
        }),
    );

    openWorkspace();
    clickMenuItem('Map appearance…');
    const dialog = screen.getByRole('dialog', { name: 'Map appearance' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Topographic' }));
    expect(harness.bridge.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ style: 'topo' }),
    );

    await act(async () => {
      resolveSettings({ ...DEFAULT_CONFIG, style: 'satellite' });
    });

    expect(
      within(dialog).getByRole('button', { name: 'Topographic' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });
});

describe('recording switch modal safety (#392, #393)', () => {
  it('disables Export map video and Export telemetry while another recording is preparing', async () => {
    const harness = installBridge();
    openWorkspace();
    await commitLoaded(harness);

    clickMenuItem('Open…');
    harness.prepare();
    fireEvent.click(screen.getByRole('menuitem', { name: 'File' }));
    expect(menuItem('Open…').getAttribute('aria-disabled')).toBe('true');
    expect(menuItem('Export map video…').getAttribute('aria-disabled')).toBe('true');
    expect(menuItem('Export telemetry…').getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(menuItem('Export map video…'));
    expect(screen.queryByRole('dialog', { name: 'Export map video' })).toBeNull();
    fireEvent.click(menuItem('Export telemetry…'));
    expect(screen.queryByRole('dialog', { name: 'Export telemetry' })).toBeNull();
    expect(harness.bridge.pickTrackOutput).not.toHaveBeenCalled();

    await harness.settle({ ok: true });
    fireEvent.keyDown(window, { key: 'Escape' });
    clickMenuItem('Export map video…');
    expect(screen.getByRole('dialog', { name: 'Export map video' })).toBeTruthy();
  });

  it('closes TrackSaveModal and clears modalOpen when a recording switch commits', async () => {
    let resolveSave!: (ack: { ok: boolean }) => void;
    const harness = installBridge();
    harness.bridge.pickTrackOutput.mockResolvedValue({
      ok: true,
      path: '/exports/flight.telemetry.json',
    });
    harness.bridge.saveTrack.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );

    openWorkspace();
    await commitLoaded(harness);

    clickMenuItem('Open…');
    clickMenuItem('Export telemetry…');
    await screen.findByRole('dialog', { name: 'Export telemetry' });

    await harness.settle({ ok: true });
    expect(screen.queryByRole('dialog', { name: 'Export telemetry' })).toBeNull();

    // Menus and hotkeys remain responsive instead of wedged with modalOpen=true.
    clickMenuItem('About');
    expect(screen.getByRole('dialog', { name: 'About' })).toBeTruthy();

    await act(async () => {
      resolveSave({ ok: true });
    });
    expect(screen.queryByRole('dialog', { name: 'Export telemetry' })).toBeNull();
  });

  it('closes ExportModal and prevents orphaned exports when a recording switch commits', async () => {
    let resolveExportPick!: (res: PickOutputResult) => void;
    const harness = installBridge();
    harness.bridge.pickExportOutput.mockImplementation(
      () =>
        new Promise<PickOutputResult>((resolve) => {
          resolveExportPick = resolve;
        }),
    );

    openWorkspace();
    await commitLoaded(harness);

    clickMenuItem('Open…');
    clickMenuItem('Export map video…');
    const dialog = screen.getByRole('dialog', { name: 'Export map video' });
    fireEvent.change(within(dialog).getByLabelText('Width'), { target: { value: '1024' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start export' }));
    expect(harness.bridge.pickExportOutput).toHaveBeenCalledTimes(1);

    await harness.settle({ ok: true });
    expect(screen.queryByRole('dialog', { name: 'Export map video' })).toBeNull();

    await act(async () => {
      resolveExportPick({ ok: true, path: '/exports/stale.mp4' });
    });
    expect(harness.bridge.startExport).not.toHaveBeenCalled();

    // New recording gets fresh default export dimensions, not the previous recording's sizes.
    clickMenuItem('Export map video…');
    expect(
      screen.getByLabelText<HTMLInputElement>('Width').value,
    ).toBe(String(DEFAULT_CONFIG.width));
  });

  it('leaves the update dialog closed when a recording switch closes ExportModal', async () => {
    const harness = installBridge();
    openWorkspace();
    await commitLoaded(harness);

    clickMenuItem('Open…');
    clickMenuItem('Export map video…');
    expect(screen.getByRole('dialog', { name: 'Export map video' })).toBeTruthy();

    harness.updateReady();
    expect(screen.queryByRole('dialog', { name: 'Update' })).toBeNull();

    await harness.settle({ ok: true });
    expect(screen.queryByRole('dialog', { name: 'Export map video' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Update' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Update ready' })).toBeTruthy();
  });

  it('keeps Map appearance open when a recording switch commits', async () => {
    const harness = installBridge();
    openWorkspace();
    await commitLoaded(harness);

    clickMenuItem('Open…');
    clickMenuItem('Map appearance…');
    expect(screen.getByRole('dialog', { name: 'Map appearance' })).toBeTruthy();

    await harness.settle({ ok: true });
    expect(screen.getByRole('dialog', { name: 'Map appearance' })).toBeTruthy();
    expect(screen.getByText('Recording — the preview shows your flight')).toBeTruthy();
  });

  it('ignores archive map video export launches while a recording pick/prepare is in flight', async () => {
    const clipPath = 'E:\\Drone\\Flights\\DJI_0001.MP4';
    const queryResult: ArchiveQueryResult = {
      totalCount: 1,
      offlineCount: 0,
      flights: [
        {
          flightId: 'flight-1',
          clips: [
            {
              path: clipPath,
              size: 1024,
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
              cameraCreationTime: '2026-01-01T10:00:00Z',
              telemetry: {
                source: 'srt',
                method: 'srt-cues',
                fixCount: 3,
                noLock: 0,
                trackDistanceM: 120,
              },
              bbox: { minLat: 46.6, maxLat: 46.61, minLon: 14.2, maxLon: 14.21 },
              track: [[{ lat: 46.6, lon: 14.2, tSec: 0 }]],
              error: null,
              splitFromKey: null,
            },
          ],
        },
      ],
    };
    const harness = installBridge();
    Object.assign(harness.bridge, {
      listArchiveRoots: vi.fn(async () => ['E:\\Drone\\Flights']),
      queryArchive: vi.fn(async () => queryResult),
      scanArchive: vi.fn(async () => ({ ok: true, scanned: 1 })),
    });

    openWorkspace();
    fireEvent.focus(await screen.findByRole('button', { name: 'Open DJI_0001.MP4 in Review' }));
    const exportMapVideo = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Export' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Map video…' }));
    };

    // Start preparing a recording via File -> Open…, then attempt the archive map video export.
    clickMenuItem('Open…');
    harness.prepare();
    await exportMapVideo();
    expect(screen.queryByRole('dialog', { name: 'Export map video' })).toBeNull();

    // Once the pick settles (canceled), map video export works normally again.
    await harness.settle({ ok: false, canceled: true });
    await exportMapVideo();
    expect(screen.getByRole('dialog', { name: 'Export map video' })).toBeTruthy();
  });

  it('opens a no-GPS archive clip in Review without a map and disables map/track exports (#684)', async () => {
    const clipPath = 'E:\\Drone\\Flights\\DJI_NO_GPS.MP4';
    const noGpsSession = {
      ...SESSION,
      fileName: 'DJI_NO_GPS.MP4',
      filePath: clipPath,
      scene: null,
      bbox: null,
    };
    const queryResult: ArchiveQueryResult = {
      totalCount: 1,
      offlineCount: 0,
      flights: [
        {
          flightId: 'no-gps-flight',
          clips: [
            {
              path: clipPath,
              size: 1024,
              mtimeMs: 1000,
              status: 'no-gps',
              availability: 'online',
              video: {
                fps: { num: 30, den: 1, value: 30, str: '30' },
                frames: 90,
                width: 1920,
                height: 1080,
                durationSec: 3,
              },
              cameraCreationTime: '2026-01-01T10:00:00Z',
              telemetry: {
                source: 'cammeta',
                method: 'dvtm-packets',
                fixCount: 0,
                noLock: 3,
                trackDistanceM: 0,
              },
              bbox: null,
              track: [],
              error: null,
              splitFromKey: null,
            },
          ],
        },
      ],
    };
    const harness = installBridge();
    Object.assign(harness.bridge, {
      getSession: vi.fn(async () => noGpsSession),
      listArchiveRoots: vi.fn(async () => ['E:\\Drone\\Flights']),
      queryArchive: vi.fn(async () => queryResult),
      scanArchive: vi.fn(async () => ({ ok: true, scanned: 1 })),
      openArchiveClip: vi.fn(async () => ({ ok: true as const })),
    });

    openWorkspace();
    fireEvent.click(await screen.findByRole('button', { name: 'Open DJI_NO_GPS.MP4 in Review' }));
    await waitFor(() => expect(document.querySelector('.pane-video video')).not.toBeNull());

    expect(document.querySelector('.map-card')).toBeNull();
    expect(screen.queryByRole('separator', { name: 'Resize map pane' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Map' })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Play' }).disabled).toBe(false);

    fireEvent.click(screen.getByRole('menuitem', { name: 'File' }));
    expect(screen.getByRole('menuitem', { name: 'Export map video…' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('menuitem', { name: 'Export telemetry…' }).getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(screen.getByRole('menuitem', { name: 'View' }));
    expect(menuItem('Map layout').getAttribute('aria-disabled')).toBe('true');
  });
});

describe('replace prompt stacked over the telemetry dialog', () => {
  it('keeps Tab with the prompt and lets Escape cancel only the prompt', async () => {
    const harness = installBridge();
    harness.bridge.pickTrackOutput
      .mockResolvedValueOnce({ ok: true, path: '/exports/flight.gpx' })
      .mockResolvedValueOnce({ ok: true, path: '/exports/flight.gpx', exists: true });
    harness.bridge.saveTrack.mockResolvedValueOnce({
      ok: false,
      code: 'FS_DISK_FULL',
      detail: 'disk full',
    } as IpcAck);

    openWorkspace();
    await commitLoaded(harness);
    clickMenuItem('Export telemetry…');
    const dialog = await screen.findByRole('dialog', { name: 'Export telemetry' });
    const tryAgain = await within(dialog).findByRole('button', { name: 'Try again' });

    fireEvent.click(tryAgain);
    const prompt = await screen.findByRole('dialog', { name: 'Replace existing file?' });
    const cancel = within(prompt).getByRole('button', { name: 'Cancel' });
    cancel.focus();
    expect(fireEvent.keyDown(cancel, { key: 'Tab' })).toBe(true);
    expect(document.activeElement).toBe(cancel);

    await act(async () => {
      fireEvent.keyDown(prompt, { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog', { name: 'Replace existing file?' })).toBeNull();
    expect(
      within(screen.getByRole('dialog', { name: 'Export telemetry' })).getByRole('button', {
        name: 'Try again',
      }),
    ).toBeTruthy();
    expect(harness.bridge.saveTrack).toHaveBeenCalledTimes(1);
  });
});
