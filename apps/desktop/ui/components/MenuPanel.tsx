'use client';

import { Fragment, useEffect, useRef } from 'react';

import type { LucideIcon } from 'lucide-react';
import {
  ArrowDownToLine,
  CircleHelp,
  FileDown,
  FileVideoCamera,
  Film,
  FolderOpen,
  Info,
  Map,
  MapPinOff,
  Palette,
  PanelRight,
  PictureInPicture2,
  PanelBottom,
  Power,
  Settings,
  SquareActivity,
} from 'lucide-react';

import type { MenuDef, MenuFlags, MenuIconId, MenuItemId } from '../lib/menumodel.js';
import { itemEnabled } from '../lib/menumodel.js';
import { MenuRow } from './MenuRow.js';

// Exported for the wiring pin in the menu panel test: the id-to-glyph mapping
// is app-owned and must not drift silently.
export const ICONS: Record<MenuIconId, LucideIcon> = {
  openFile: FileVideoCamera,
  folderOpen: FolderOpen,
  export: ArrowDownToLine,
  exportTelemetry: FileDown,
  telemetry: SquareActivity,
  telemetryOutside: PanelBottom,
  telemetryFootage: Film,
  telemetryMap: Map,
  mapAppearance: Palette,
  settings: Settings,
  exit: Power,
  map: Map,
  mapSidebar: PanelRight,
  mapPip: PictureInPicture2,
  mapOff: MapPinOff,
  help: CircleHelp,
  info: Info,
};

export interface MenuPanelProps {
  menu: MenuDef;
  active: number | null;
  submenu?: number;
  subActive?: number | null;
  flags: MenuFlags;
  checkedItems?: Partial<Record<MenuItemId, boolean>>;
  onHoverRow: (index: number) => void;
  onActivateRow: (index: number) => void;
  onHoverSubRow?: (parentIndex: number, index: number) => void;
  onActivateSubRow?: (parentIndex: number, index: number) => void;
}

export function MenuPanel({
  menu,
  active,
  submenu,
  subActive,
  flags,
  checkedItems,
  onHoverRow,
  onActivateRow,
  onHoverSubRow,
  onActivateSubRow,
}: MenuPanelProps) {
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const subRowRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Roving focus: the live row holds DOM focus so a screen reader announces
  // every selection move the highlight shows.
  useEffect(() => {
    if (submenu !== undefined && subActive !== null && subActive !== undefined) {
      subRowRefs.current[subActive]?.focus();
      return;
    }
    if (active === null) return;
    rowRefs.current[active]?.focus();
  }, [active, submenu, subActive]);

  return (
    <div className="menu-panel" role="menu" aria-label={menu.label}>
      {menu.items.map((item, index) => {
        const ItemIcon = ICONS[item.icon];
        const children = item.children && item.children.length > 0 ? item.children : null;
        const submenuOpen = children !== null && submenu === index;
        const row = (
          <MenuRow
            label={item.label}
            hint={item.hint}
            role={item.role}
            icon={<ItemIcon size={16} />}
            active={index === active}
            disabled={!itemEnabled(item.id, flags)}
            checked={checkedItems?.[item.id]}
            value={item.id === 'mapLayout' ? children?.find((child) => checkedItems?.[child.id])?.label : undefined}
            hasSubmenu={children !== null}
            submenuOpen={submenuOpen}
            onHover={() => onHoverRow(index)}
            onActivate={() => onActivateRow(index)}
            buttonRef={(node) => {
              rowRefs.current[index] = node;
            }}
          />
        );
        return (
          <Fragment key={item.id}>
            {item.separatorBefore ? <div className="menu-separator" role="separator" /> : null}
            {children ? (
              <div className="menu-submenu-anchor" role="presentation">
                {row}
                {submenuOpen ? (
                  <div
                    className="menu-panel menu-submenu"
                    role="menu"
                    aria-label={item.submenuLabel ?? item.label}
                  >
                    {children.map((subItem, subIndex) => {
                      const SubIcon = ICONS[subItem.icon];
                      return (
                        <MenuRow
                          key={subItem.id}
                          label={subItem.label}
                          hint={subItem.hint}
                          role={subItem.role}
                          icon={<SubIcon size={16} />}
                          active={subIndex === subActive}
                          disabled={!itemEnabled(subItem.id, flags)}
                          checked={checkedItems?.[subItem.id]}
                          onHover={() => onHoverSubRow?.(index, subIndex)}
                          onActivate={() => onActivateSubRow?.(index, subIndex)}
                          buttonRef={(node) => {
                            subRowRefs.current[subIndex] = node;
                          }}
                        />
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : (
              row
            )}
          </Fragment>
        );
      })}
    </div>
  );
}
