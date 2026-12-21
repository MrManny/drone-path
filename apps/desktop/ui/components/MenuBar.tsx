'use client';

import { RotateCw } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';

import { useMenuKeys } from '../hooks/useMenuKeys.js';
import type { MenuFlags, MenuItemId, MenuId } from '../lib/menumodel.js';
import { useTranslation } from '../lib/i18n.js';
import { menuBar } from '../lib/menumodel.js';
import { MenuPanel } from './MenuPanel.js';

export interface MenuBarProps {
  hasRecording: boolean;
  hasGps?: boolean;
  opening: boolean;
  /** Menu keys are inert while a modal dialog holds the workspace. */
  modalOpen: boolean;
  onOpenUpdate?: () => void;
  /** Checked state for toggleable menu items. */
  checkedItems?: Partial<Record<MenuItemId, boolean>>;
  onActivate: (item: MenuItemId) => void;
  onMenuOpenChange: (open: boolean) => void;
}

export function MenuBar({
  hasRecording,
  hasGps,
  opening,
  modalOpen,
  onOpenUpdate,
  checkedItems,
  onActivate,
  onMenuOpenChange,
}: MenuBarProps) {
  const t = useTranslation();
  const updateLabel = t('menuBar.updateReady');
  const menus = useMemo(() => menuBar(t), [t]);
  const flags = useMemo<MenuFlags>(
    () => ({ hasRecording, ...(hasGps !== undefined ? { hasGps } : {}), opening }),
    [hasRecording, hasGps, opening],
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Partial<Record<MenuId, HTMLButtonElement | null>>>({});
  const { state, dispatch } = useMenuKeys(flags, {
    modalOpen,
    onActivate,
    onOpenChange: onMenuOpenChange,
    // The closed bar claims Left/Right as label navigation (see useMenuKeys);
    // that claim applies only to events inside the bar.
    inBar: (target) => target instanceof Node && rootRef.current?.contains(target) === true,
  });

  useEffect(() => {
    const onMouseDown = (e: MouseEvent): void => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      dispatch({ type: 'close' });
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [dispatch]);

  const wasOpen = useRef<MenuId | null>(null);
  const wasLabel = useRef(0);
  // Keyboard label navigation moves DOM focus onto the label that now holds
  // the roving Tab stop. Pointer-driven label changes never reach this: they
  // open a menu in the same transition and focus belongs on its rows.
  useEffect(() => {
    const moved = wasLabel.current !== state.label;
    wasLabel.current = state.label;
    if (!moved || state.open !== null) return;
    labelRefs.current[menus[state.label]?.id]?.focus();
  }, [menus, state.label, state.open]);

  // Closing must not strand focus on a removed row: return it to the label of
  // the menu that closed, unless an outside click already moved it away. Runs
  // in a layout effect so a dialog opening in the same commit captures the
  // menu label (not document.body) as its opener in useModalFocus.
  useLayoutEffect(() => {
    const previous = wasOpen.current;
    wasOpen.current = state.open;
    if (state.open !== null || previous === null) return;
    // A click elsewhere has already moved focus to a live element: leave it.
    // A removed row (unmounted panel) counts as no focus and gets restored.
    const held = document.activeElement;
    const movedAway =
      held instanceof HTMLElement &&
      held.isConnected &&
      held !== document.body &&
      !rootRef.current?.contains(held);
    if (movedAway) return;
    labelRefs.current[previous]?.focus();
  }, [state.open]);

  const menu = (
    <div
      className="menu-bar-menus"
      role="menubar"
      aria-label={t('menuBar.mainMenu')}
      ref={rootRef}
      tabIndex={-1}
      onKeyDown={(e) => {
        // Tab closes the open menu and stays unclaimed so the browser
        // continues in normal navigation order from the label.
        if (e.key !== 'Tab' || state.open === null) return;
        const menu = state.open;
        dispatch({ type: 'close' });
        labelRefs.current[menu]?.focus();
      }}
      onBlur={(e) => {
        // Focus leaving the bar closes the open menu, like an outside click.
        if (!e.currentTarget.contains(e.relatedTarget)) {
          dispatch({ type: 'close' });
        }
      }}
    >
      {menus.map((menu, index) => {
        const open = state.open === menu.id;
        return (
          <div
            className={`menu-bar-slot${menu.align === 'end' ? ' end' : ''}`}
            role="presentation"
            key={menu.id}
          >
            <button
              type="button"
              ref={(node) => {
                labelRefs.current[menu.id] = node;
              }}
              role="menuitem"
              className={`menu-bar-label${open ? ' open' : ''}`}
              aria-haspopup="menu"
              aria-expanded={open}
              tabIndex={index === state.label ? 0 : -1}
              onFocus={() => dispatch({ type: 'focusLabel', menu: menu.id })}
              onClick={() => dispatch({ type: 'toggle', menu: menu.id })}
              onMouseEnter={() => dispatch({ type: 'hoverMenu', menu: menu.id })}
            >
              {menu.label}
            </button>
            {open ? (
              <MenuPanel
                menu={menu}
                active={state.active}
                submenu={state.submenu}
                subActive={state.subActive}
                flags={flags}
                checkedItems={checkedItems}
                onHoverRow={(rowIndex) => dispatch({ type: 'hoverRow', index: rowIndex })}
                onActivateRow={(rowIndex) => dispatch({ type: 'activateRow', index: rowIndex })}
                onHoverSubRow={(parentIndex, subIndex) =>
                  dispatch({ type: 'hoverSubRow', parentIndex, index: subIndex })
                }
                onActivateSubRow={(parentIndex, subIndex) =>
                  dispatch({ type: 'activateSubRow', parentIndex, index: subIndex })
                }
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="menu-bar">
      {menu}
      {onOpenUpdate ? (
        <button
          type="button"
          className="menu-bar-update"
          aria-label={updateLabel}
          aria-haspopup="dialog"
          aria-disabled={modalOpen || undefined}
          title={updateLabel}
          onClick={(event) => {
            if (modalOpen) return;
            // The dialog captures the focused opener and restores it on dismissal.
            event.currentTarget.focus();
            onOpenUpdate();
          }}
        >
          <RotateCw size={18} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
