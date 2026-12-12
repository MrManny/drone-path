import { describe, expect, it } from 'vitest';

import type { MenuFlags, MenuId } from '../../ui/lib/menumodel.js';
import { INITIAL_MENU_STATE, reduceMenu } from '../../ui/lib/menustate.js';
import type { MenuEvent, MenuState } from '../../ui/lib/menustate.js';

const LOADED: MenuFlags = { hasRecording: true, opening: false };
const EMPTY: MenuFlags = { hasRecording: false, opening: false };

function run(
  events: MenuEvent[],
  flags: MenuFlags = LOADED,
  from: MenuState = INITIAL_MENU_STATE,
): { state: MenuState; commands: unknown[] } {
  let state = from;
  const commands: unknown[] = [];
  for (const event of events) {
    const result = reduceMenu(state, event, flags);
    state = result.state;
    if (result.command) commands.push(result.command);
  }
  return { state, commands };
}

describe('reduceMenu pointer behavior', () => {
  it('opens a menu on its label without highlighting a row', () => {
    const { state } = run([{ type: 'toggle', menu: 'file' }]);
    expect(state).toEqual({ open: 'file', active: null, altPending: false, label: 0 });
  });

  it('toggles the open menu closed', () => {
    const { state } = run([
      { type: 'toggle', menu: 'file' },
      { type: 'toggle', menu: 'file' },
    ]);
    expect(state.open).toBeNull();
  });

  it('switches between open menus on label hover', () => {
    const { state } = run([
      { type: 'toggle', menu: 'file' },
      { type: 'hoverMenu', menu: 'view' },
    ]);
    expect(state.open).toBe('view');
  });

  it('keeps the bar closed when hovering labels with nothing open', () => {
    const { state } = run([{ type: 'hoverMenu', menu: 'view' }]);
    expect(state.open).toBeNull();
  });

  it('highlights the hovered row only while a menu is open', () => {
    const open = run([{ type: 'toggle', menu: 'file' }, { type: 'hoverRow', index: 2 }]);
    expect(open.state.active).toBe(2);
    const closed = run([{ type: 'hoverRow', index: 2 }]);
    expect(closed.state.active).toBeNull();
  });

  it('closes everything on an outside click', () => {
    const { state } = run([
      { type: 'toggle', menu: 'file' },
      { type: 'hoverRow', index: 1 },
      { type: 'close' },
    ]);
    expect(state).toEqual(INITIAL_MENU_STATE);
  });

  it('runs the clicked row and closes the menu', () => {
    const { state, commands } = run([
      { type: 'toggle', menu: 'file' },
      { type: 'activateRow', index: 0 },
    ]);
    expect(state.open).toBeNull();
    expect(commands).toEqual([{ type: 'activate', item: 'open' }]);
  });

  it('ignores a clicked row outside an open menu', () => {
    const { commands } = run([{ type: 'activateRow', index: 0 }]);
    expect(commands).toEqual([]);
  });
});

describe('reduceMenu keyboard navigation', () => {
  const opened: MenuState = { open: 'file', active: null, altPending: false, label: 0 };

  it('walks the rows with ArrowDown and wraps', () => {
    const downs = (count: number): MenuEvent[] =>
      Array.from({ length: count }, () => ({ type: 'keyDown', key: 'ArrowDown' }) as const);
    expect(run(downs(5), LOADED, opened).state.active).toBe(4);
    expect(run(downs(6), LOADED, opened).state.active).toBe(0);
  });

  it('walks upwards from the end and wraps', () => {
    const { state } = run(
      [
        { type: 'keyDown', key: 'ArrowUp' },
        { type: 'keyDown', key: 'ArrowUp' },
      ],
      LOADED,
      opened,
    );
    expect(state.active).toBe(3);
  });

  it('switches menus with the arrow keys, preselecting the first row', () => {
    const right = run([{ type: 'keyDown', key: 'ArrowRight' }], LOADED, opened);
    expect(right.state).toMatchObject({ open: 'view', active: 0 });
    const left = run([{ type: 'keyDown', key: 'ArrowLeft' }], LOADED, opened);
    expect(left.state).toMatchObject({ open: 'help', active: 0 });
  });

  it('activates the highlighted row and closes the menu', () => {
    for (const key of ['Enter', ' ', 'Spacebar']) {
      const { state, commands } = run(
        [{ type: 'keyDown', key: 'ArrowDown' }, { type: 'keyDown', key }],
        LOADED,
        opened,
      );
      expect(state.open).toBeNull();
      expect(commands).toEqual([{ type: 'activate', item: 'open' }]);
    }
  });

  it('closes on Escape without running anything', () => {
    const { state, commands } = run([{ type: 'keyDown', key: 'Escape' }], LOADED, opened);
    expect(state.open).toBeNull();
    expect(commands).toEqual([]);
  });

  it('ignores held Enter and held arrows for activation', () => {
    const { state, commands } = run(
      [
        { type: 'keyDown', key: 'ArrowDown' },
        { type: 'keyDown', key: 'Enter', repeat: true },
      ],
      LOADED,
      opened,
    );
    expect(state.open).toBe('file');
    expect(commands).toEqual([]);
  });

  it('does nothing for unclaimed keys', () => {
    const { state, commands } = run([{ type: 'keyDown', key: 'x' }], LOADED, opened);
    expect(state).toEqual(opened);
    expect(commands).toEqual([]);
  });

  it('jumps to the first and last enabled items on Home and End (#406)', () => {
    expect(run([{ type: 'keyDown', key: 'Home' }], LOADED, { ...opened, active: 2 }).state.active).toBe(0);
    expect(run([{ type: 'keyDown', key: 'End' }], LOADED, { ...opened, active: 0 }).state.active).toBe(4);

    const openingFlags: MenuFlags = { hasRecording: true, opening: true };
    expect(run([{ type: 'keyDown', key: 'Home' }], openingFlags, { ...opened, active: 1 }).state.active).toBe(4);

    const emptyOpeningFlags: MenuFlags = { hasRecording: false, opening: true };
    expect(run([{ type: 'keyDown', key: 'Home' }], emptyOpeningFlags, { ...opened, active: 1 }).state.active).toBe(4);
    expect(run([{ type: 'keyDown', key: 'End' }], emptyOpeningFlags, { ...opened, active: 0 }).state.active).toBe(4);
  });
});

describe('reduceMenu activation rules', () => {
  const onDisabled: MenuState = { open: 'file', active: 2, altPending: false, label: 0 };

  it('keeps the menu open and yields nothing for a disabled row', () => {
    const { state, commands } = run([{ type: 'keyDown', key: 'Enter' }], EMPTY, onDisabled);
    expect(state).toEqual(onDisabled);
    expect(commands).toEqual([]);
  });

  it('ignores Enter and Space until a row is highlighted', () => {
    const opened: MenuState = { open: 'file', active: null, altPending: false, label: 0 };
    const { state, commands } = run([{ type: 'keyDown', key: 'Enter' }], LOADED, opened);
    expect(state).toEqual(opened);
    expect(commands).toEqual([]);
  });

  it('activates About in the Help menu without a recording', () => {
    const onAbout: MenuState = { open: 'help', active: 1, altPending: false, label: 2 };
    const { state, commands } = run([{ type: 'keyDown', key: 'Enter' }], EMPTY, onAbout);
    expect(state.open).toBeNull();
    expect(commands).toEqual([{ type: 'activate', item: 'about' }]);
  });
});

describe('reduceMenu Alt behavior', () => {
  it('opens File on a bare press-and-release of Alt', () => {
    const { state } = run([
      { type: 'keyDown', key: 'Alt' },
      { type: 'keyUp', key: 'Alt' },
    ]);
    expect(state).toMatchObject({ open: 'file', active: 0, altPending: false });
  });

  it('closes the bar on a second bare Alt press-and-release', () => {
    const { state } = run([
      { type: 'toggle', menu: 'file' },
      { type: 'keyDown', key: 'Alt' },
      { type: 'keyUp', key: 'Alt' },
    ]);
    expect(state.open).toBeNull();
  });

  it.for<{ menu: MenuId; key: string }>([
    { menu: 'file', key: 'f' },
    { menu: 'view', key: 'v' },
    { menu: 'help', key: 'h' },
  ])('opens $menu on Alt+$key directly', ({ menu, key }) => {
    const { state } = run([
      { type: 'keyDown', key: 'Alt' },
      { type: 'keyDown', key: key.toUpperCase(), altKey: true },
      { type: 'keyUp', key: 'Alt' },
    ]);
    expect(state).toMatchObject({ open: menu, active: 0, altPending: false });
  });

  it('does not toggle the bar for Alt with another key', () => {
    const { state } = run([
      { type: 'keyDown', key: 'Alt' },
      { type: 'keyDown', key: 'x', altKey: true },
      { type: 'keyUp', key: 'Alt' },
    ]);
    expect(state.open).toBeNull();
  });

  it('cancels the Alt toggle once another key is pressed', () => {
    const { state } = run([
      { type: 'keyDown', key: 'Alt' },
      { type: 'keyDown', key: 'Escape' },
      { type: 'keyUp', key: 'Alt' },
    ]);
    expect(state.open).toBeNull();
    expect(state.altPending).toBe(false);
  });

  it('ignores the Alt key auto-repeat', () => {
    const { state } = run([
      { type: 'keyDown', key: 'Alt' },
      { type: 'keyDown', key: 'Alt', repeat: true },
      { type: 'keyUp', key: 'Alt' },
    ]);
    expect(state.open).toBe('file');
  });
});

describe('reduceMenu label navigation (single Tab stop)', () => {
  it('walks the top-level labels with the arrows and wraps', () => {
    expect(run([{ type: 'keyDown', key: 'ArrowRight' }]).state.label).toBe(1);
    expect(run([{ type: 'keyDown', key: 'ArrowLeft' }]).state.label).toBe(2);
    const around = run([
      { type: 'keyDown', key: 'ArrowRight' },
      { type: 'keyDown', key: 'ArrowRight' },
      { type: 'keyDown', key: 'ArrowRight' },
    ]);
    expect(around.state.label).toBe(0);
  });

  it('keeps the bar closed while the arrows walk the labels', () => {
    const { state, commands } = run([{ type: 'keyDown', key: 'ArrowRight' }]);
    expect(state.open).toBeNull();
    expect(commands).toEqual([]);
  });

  it('keeps the roving stop on the closed menu when a menu closes', () => {
    const { state } = run([
      { type: 'toggle', menu: 'help' },
      { type: 'keyDown', key: 'Escape' },
    ]);
    expect(state).toMatchObject({ open: null, label: 2 });
  });

  it('points the roving stop at the menu that opens', () => {
    expect(run([{ type: 'toggle', menu: 'view' }]).state.label).toBe(1);
    expect(run([{ type: 'keyDown', key: 'h', altKey: true }]).state.label).toBe(2);
    const switched = run([
      { type: 'toggle', menu: 'file' },
      { type: 'keyDown', key: 'ArrowRight' },
    ]);
    expect(switched.state).toMatchObject({ open: 'view', label: 1 });
  });

  it('treats an idempotent close as no transition at all', () => {
    const result = reduceMenu(INITIAL_MENU_STATE, { type: 'close' }, LOADED);
    expect(result.state).toBe(INITIAL_MENU_STATE);
  });

  it('moves to first and last labels on Home and End when closed (#406)', () => {
    const atHelp: MenuState = { ...INITIAL_MENU_STATE, label: 2 };
    expect(run([{ type: 'keyDown', key: 'Home' }], LOADED, atHelp).state).toMatchObject({
      open: null,
      label: 0,
    });
    expect(run([{ type: 'keyDown', key: 'End' }], LOADED, INITIAL_MENU_STATE).state).toMatchObject({
      open: null,
      label: 2,
    });
  });

  it.for(['ArrowDown', 'Enter', ' ', 'Spacebar'])(
    'opens the focused label menu on %s with item 0 active (#406)',
    (key) => {
      const atView: MenuState = { ...INITIAL_MENU_STATE, label: 1 };
      const { state, commands } = run([{ type: 'keyDown', key }], LOADED, atView);
      expect(state).toMatchObject({ open: 'view', active: 0, label: 1 });
      expect(commands).toEqual([]);
    },
  );

  it('opens the focused label menu on ArrowUp with the last item active (#406)', () => {
    const atView: MenuState = { ...INITIAL_MENU_STATE, label: 1 };
    const { state, commands } = run([{ type: 'keyDown', key: 'ArrowUp' }], LOADED, atView);
    expect(state).toMatchObject({ open: 'view', active: 3, label: 1 });
    expect(commands).toEqual([]);
  });

  it('opens and activates the Live telemetry placement submenu via hover and keyboard', () => {
    const hovered = run([
      { type: 'toggle', menu: 'view' },
      { type: 'hoverRow', index: 2 },
    ]);
    expect(hovered.state).toMatchObject({ open: 'view', active: 2, submenu: 2, subActive: null });

    const activatedSub = run([
      { type: 'toggle', menu: 'view' },
      { type: 'hoverRow', index: 2 },
      { type: 'hoverSubRow', parentIndex: 2, index: 1 },
      { type: 'activateSubRow', parentIndex: 2, index: 1 },
    ]);
    expect(activatedSub.state.open).toBeNull();
    expect(activatedSub.commands).toEqual([{ type: 'activate', item: 'reviewTelemetryMap' }]);

    const kbActivated = run([
      { type: 'toggle', menu: 'view' },
      { type: 'keyDown', key: 'ArrowDown' },
      { type: 'keyDown', key: 'ArrowDown' },
      { type: 'keyDown', key: 'ArrowDown' },
      { type: 'keyDown', key: 'ArrowRight' },
      { type: 'keyDown', key: 'ArrowDown' },
      { type: 'keyDown', key: 'ArrowDown' },
      { type: 'keyDown', key: 'Enter' },
    ]);
    expect(kbActivated.state.open).toBeNull();
    expect(kbActivated.commands).toEqual([{ type: 'activate', item: 'reviewTelemetryFootage' }]);

    const kbBackedOut = run([
      { type: 'toggle', menu: 'view' },
      { type: 'hoverRow', index: 2 },
      { type: 'keyDown', key: 'ArrowRight' },
      { type: 'keyDown', key: 'ArrowLeft' },
    ]);
    expect(kbBackedOut.state).toMatchObject({ open: 'view', active: 2 });
    expect(kbBackedOut.state.submenu).toBeUndefined();
  });

  it('ignores auto-repeated Enter/Space on the closed bar (#406)', () => {
    const { state } = run([{ type: 'keyDown', key: 'Enter', repeat: true }], LOADED, INITIAL_MENU_STATE);
    expect(state).toEqual(INITIAL_MENU_STATE);
  });

  it('syncs the roving label stop on focusLabel only while closed (#406)', () => {
    expect(run([{ type: 'focusLabel', menu: 'view' }]).state).toMatchObject({ open: null, label: 1 });
    const opened: MenuState = { open: 'file', active: 0, altPending: false, label: 0 };
    expect(run([{ type: 'focusLabel', menu: 'view' }], LOADED, opened).state).toEqual(opened);
  });
});
