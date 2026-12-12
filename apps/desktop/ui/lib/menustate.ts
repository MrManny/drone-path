import type { MenuDef, MenuFlags, MenuItemDef, MenuItemId, MenuId } from './menumodel.js';
import { MENU_BAR, itemEnabled, menuOf } from './menumodel.js';

/** Which menu is open and which of its rows keyboard/hover highlights. */
export interface MenuState {
  open: MenuId | null;
  /** Index into the open menu's items, or null when nothing is highlighted. */
  active: number | null;
  /** Index of the parent row whose submenu is open; omitted when none is open. */
  submenu?: number;
  /** Index into the open submenu's children, or null when hovering the parent row. */
  subActive?: number | null;
  /** Alt went down and nothing else has been pressed since (Windows menu toggle). */
  altPending: boolean;
  /** Index of the top-level label holding the menubar's single Tab stop. */
  label: number;
}

export const INITIAL_MENU_STATE: MenuState = { open: null, active: null, altPending: false, label: 0 };

/** What the host should run for this transition, if anything. */
type MenuCommand = { type: 'activate'; item: MenuItemId } | null;

interface MenuKeyEvent {
  key: string;
  altKey?: boolean;
  repeat?: boolean;
}

export type MenuEvent =
  | { type: 'toggle'; menu: MenuId }
  | { type: 'focusLabel'; menu: MenuId }
  | { type: 'hoverMenu'; menu: MenuId }
  | { type: 'hoverRow'; index: number }
  | { type: 'activateRow'; index: number }
  | { type: 'hoverSubRow'; parentIndex: number; index: number }
  | { type: 'activateSubRow'; parentIndex: number; index: number }
  | { type: 'close' }
  | { type: 'keyDown'; key: string; altKey?: boolean; repeat?: boolean }
  | { type: 'keyUp'; key: string };

interface MenuResult {
  state: MenuState;
  command: MenuCommand;
}

function indexOfMenu(menu: MenuId, defs: readonly MenuDef[]): number {
  const index = defs.findIndex((def) => def.id === menu);
  return index === -1 ? 0 : index;
}

function openMenu(menu: MenuId, active: number | null, defs: readonly MenuDef[]): MenuResult {
  return {
    state: { open: menu, active, altPending: false, label: indexOfMenu(menu, defs) },
    command: null,
  };
}

function closed(state: MenuState): MenuResult {
  // The roving Tab stop survives open/close; only the menu itself goes away.
  // Already-closed states come back untouched so the cheap idempotent
  // "close" pings from outside clicks stay no-ops.
  if (state.open === null && !state.altPending) return { state, command: null };
  return { state: { ...INITIAL_MENU_STATE, label: state.label }, command: null };
}

function moved(state: MenuState, active: number): MenuResult {
  return {
    state: { open: state.open, active, altPending: state.altPending, label: state.label },
    command: null,
  };
}

function openSubmenu(state: MenuState, parentIndex: number, subActive: number | null): MenuResult {
  return {
    state: {
      open: state.open,
      active: parentIndex,
      submenu: parentIndex,
      subActive,
      altPending: false,
      label: state.label,
    },
    command: null,
  };
}

function firstEnabledIndex(items: readonly MenuItemDef[], flags: MenuFlags): number {
  const index = items.findIndex((item) => itemEnabled(item.id, flags));
  return index === -1 ? 0 : index;
}

function lastEnabledIndex(items: readonly MenuItemDef[], flags: MenuFlags): number {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (itemEnabled(items[i].id, flags)) return i;
  }
  return Math.max(0, items.length - 1);
}

function submenuItemsOf(menu: MenuDef, parentIndex: number | undefined): readonly MenuItemDef[] | null {
  if (parentIndex === undefined) return null;
  const children = menu.items[parentIndex]?.children;
  return children && children.length > 0 ? children : null;
}

export function reduceMenu(
  state: MenuState,
  event: MenuEvent,
  flags: MenuFlags,
  defs: readonly MenuDef[] = MENU_BAR,
): MenuResult {
  switch (event.type) {
    case 'toggle':
      // Pointer interaction cancels a pending Alt toggle.
      return state.open === event.menu
        ? closed(state)
        : openMenu(event.menu, null, defs);
    case 'focusLabel': {
      if (state.open !== null) return { state, command: null };
      const label = indexOfMenu(event.menu, defs);
      return label === state.label
        ? { state, command: null }
        : { state: { ...state, label }, command: null };
    }
    case 'hoverMenu':
      if (state.open === null || state.open === event.menu) {
        // Pointer movement cancels a pending Alt toggle and nothing else.
        return state.altPending ? { state: { ...state, altPending: false }, command: null } : { state, command: null };
      }
      return openMenu(event.menu, null, defs);
    case 'hoverRow': {
      if (state.open === null) return { state, command: null };
      const menu = menuOf(state.open, defs);
      const item = menu.items[event.index];
      if (item?.children && item.children.length > 0 && itemEnabled(item.id, flags)) {
        return openSubmenu(state, event.index, null);
      }
      return moved({ ...state, altPending: false }, event.index);
    }
    case 'activateRow': {
      if (state.open === null) return { state, command: null };
      return activateRow(state, menuOf(state.open, defs), event.index, flags);
    }
    case 'hoverSubRow': {
      if (state.open === null) return { state, command: null };
      const children = submenuItemsOf(menuOf(state.open, defs), event.parentIndex);
      if (!children || !children[event.index]) return { state, command: null };
      return openSubmenu(state, event.parentIndex, event.index);
    }
    case 'activateSubRow': {
      if (state.open === null) return { state, command: null };
      const children = submenuItemsOf(menuOf(state.open, defs), event.parentIndex);
      const subItem = children?.[event.index];
      return subItem ? activate(state, subItem.id, flags) : { state, command: null };
    }
    case 'close':
      return closed(state);
    case 'keyDown':
      return keyDown(state, event, flags, defs);
    case 'keyUp':
      return keyUp(state, defs);
  }
}

function keyDown(
  state: MenuState,
  event: MenuKeyEvent & { type: 'keyDown' },
  flags: MenuFlags,
  defs: readonly MenuDef[],
): MenuResult {
  if (event.key === 'Alt') {
    if (event.repeat === true) return { state, command: null };
    return { state: { ...state, altPending: true }, command: null };
  }

  // Alt+F/V/H open their menu directly; the later Alt release must not toggle.
  if (event.altKey === true) {
    const menu = defs.find((def) => def.mnemonic === event.key.toLowerCase());
    return menu ? openMenu(menu.id, 0, defs) : closed(state);
  }

  if (state.altPending) {
    state = { ...state, altPending: false };
  }
  if (state.open === null) {
    // Closed bar: Left/Right/Home/End walk top-level labels; Down/Up/Enter/Space open the focused menu.
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const delta = event.key === 'ArrowLeft' ? -1 : 1;
      return { state: { ...state, label: (state.label + delta + defs.length) % defs.length }, command: null };
    }
    if (event.key === 'Home') {
      return state.label === 0 ? { state, command: null } : { state: { ...state, label: 0 }, command: null };
    }
    if (event.key === 'End') {
      const lastLabel = defs.length - 1;
      return state.label === lastLabel
        ? { state, command: null }
        : { state: { ...state, label: lastLabel }, command: null };
    }
    const focused = defs[state.label] ?? defs[0];
    if (event.key === 'ArrowDown') {
      return openMenu(focused.id, 0, defs);
    }
    if (event.key === 'ArrowUp') {
      return openMenu(focused.id, Math.max(0, focused.items.length - 1), defs);
    }
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
      if (event.repeat === true) return { state, command: null };
      return openMenu(focused.id, 0, defs);
    }
    return { state, command: null };
  }

  const menu = menuOf(state.open, defs);
  const openSub = submenuItemsOf(menu, state.submenu);
  if (openSub && state.submenu !== undefined && state.subActive !== null && state.subActive !== undefined) {
    switch (event.key) {
      case 'Escape':
        return closed(state);
      case 'ArrowLeft':
        return moved(state, state.submenu);
      case 'ArrowRight':
        return openMenu(stepMenu(state.open, defs, 1), 0, defs);
      case 'ArrowDown':
        return openSubmenu(state, state.submenu, (state.subActive + 1) % openSub.length);
      case 'ArrowUp':
        return openSubmenu(state, state.submenu, (state.subActive - 1 + openSub.length) % openSub.length);
      case 'Home':
        return openSubmenu(state, state.submenu, firstEnabledIndex(openSub, flags));
      case 'End':
        return openSubmenu(state, state.submenu, lastEnabledIndex(openSub, flags));
      case 'Enter':
      case ' ':
      case 'Spacebar':
        if (event.repeat === true) return { state, command: null };
        return activate(state, openSub[state.subActive].id, flags);
      default:
        return { state, command: null };
    }
  }

  const last = menu.items.length - 1;
  switch (event.key) {
    case 'Escape':
      return closed(state);
    case 'ArrowDown':
      return moved(state, state.active === null ? 0 : (state.active + 1) % menu.items.length);
    case 'ArrowUp':
      return moved(state, state.active === null ? last : (state.active - 1 + menu.items.length) % menu.items.length);
    case 'Home':
      return moved(state, firstEnabledIndex(menu.items, flags));
    case 'End':
      return moved(state, lastEnabledIndex(menu.items, flags));
    case 'ArrowLeft':
      return openMenu(stepMenu(state.open, defs, -1), 0, defs);
    case 'ArrowRight': {
      if (state.active !== null) {
        const activeItem = menu.items[state.active];
        if (activeItem?.children && activeItem.children.length > 0 && itemEnabled(activeItem.id, flags)) {
          return openSubmenu(state, state.active, firstEnabledIndex(activeItem.children, flags));
        }
      }
      return openMenu(stepMenu(state.open, defs, 1), 0, defs);
    }
    case 'Enter':
    case ' ':
    case 'Spacebar':
      if (event.repeat === true || state.active === null) return { state, command: null };
      return activateRow(state, menu, state.active, flags);
    default:
      return { state, command: null };
  }
}

function activateRow(state: MenuState, menu: MenuDef, index: number, flags: MenuFlags): MenuResult {
  const item = menu.items[index];
  if (!item || !itemEnabled(item.id, flags)) return { state, command: null };
  // Live telemetry also toggles when activated. Map layout only opens its submenu.
  if (item.id === 'mapLayout' && item.children) {
    return openSubmenu(state, index, firstEnabledIndex(item.children, flags));
  }
  return activate(state, item.id, flags);
}

function activate(state: MenuState, item: MenuItemId, flags: MenuFlags): MenuResult {
  // A disabled row yields nothing and keeps the menu open, like Windows.
  if (!itemEnabled(item, flags)) return { state, command: null };
  return { state: { ...INITIAL_MENU_STATE, label: state.label }, command: { type: 'activate', item } };
}

function keyUp(state: MenuState, defs: readonly MenuDef[]): MenuResult {
  // Press-and-release Alt with nothing in between toggles the bar.
  if (!state.altPending) return { state, command: null };
  return state.open === null ? openMenu(defs[0].id, 0, defs) : closed(state);
}

function stepMenu(current: MenuId, defs: readonly MenuDef[], delta: 1 | -1): MenuId {
  const index = defs.findIndex((def) => def.id === current);
  const next = (index + delta + defs.length) % defs.length;
  return defs[next].id;
}
