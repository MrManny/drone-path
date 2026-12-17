import { tEnglish } from '../../shared/desktop-i18n/loader.js';
import type { Translate } from '../../shared/desktop-i18n/loader.js';

export type MenuId = 'file' | 'view' | 'help';

export type MenuItemId =
  | 'open'
  | 'openFolder'
  | 'exportVideo'
  | 'exportTelemetry'
  | 'settings'
  | 'reviewTelemetry'
  | 'reviewTelemetryOutside'
  | 'reviewTelemetryFootage'
  | 'reviewTelemetryMap'
  | 'appSettings'
  | 'exit'
  | 'mapLayout'
  | 'mapSidebar'
  | 'mapPip'
  | 'mapOff'
  | 'documentation'
  | 'about';

export type MenuIconId =
  | 'openFile'
  | 'folderOpen'
  | 'export'
  | 'exportTelemetry'
  | 'telemetry'
  | 'telemetryOutside'
  | 'telemetryFootage'
  | 'telemetryMap'
  | 'mapAppearance'
  | 'settings'
  | 'exit'
  | 'map'
  | 'mapSidebar'
  | 'mapPip'
  | 'mapOff'
  | 'help'
  | 'info';

export interface MenuItemDef {
  id: MenuItemId;
  label: string;
  icon: MenuIconId;
  /** Right-aligned shortcut hint, e.g. "Ctrl+O". */
  hint?: string;
  role?: 'menuitem' | 'menuitemcheckbox' | 'menuitemradio';
  separatorBefore?: boolean;
  /** Nested submenu items opened on hover or ArrowRight. */
  children?: readonly MenuItemDef[];
  /** Accessible name for the nested submenu; falls back to `label`. */
  submenuLabel?: string;
}

export interface MenuDef {
  id: MenuId;
  label: string;
  /** Lower-case letter opening this menu behind Alt, e.g. "f" for File. */
  mnemonic: string;
  /** End-aligned menus hang right, like Help in Windows apps. */
  align: 'start' | 'end';
  items: MenuItemDef[];
}

export function menuBar(t: Translate): readonly MenuDef[] {
  return [
    {
      id: 'file',
      label: t('menumodel.file'),
      mnemonic: 'f',
      align: 'start',
      items: [
        { id: 'open', label: t('menumodel.open'), icon: 'openFile', hint: 'Ctrl+O' },
        { id: 'openFolder', label: t('menumodel.openFolder'), icon: 'folderOpen' },
        { id: 'exportVideo', label: t('menumodel.exportVideo'), icon: 'export' },
        { id: 'exportTelemetry', label: t('menumodel.exportTelemetry'), icon: 'exportTelemetry' },
        { id: 'exit', label: t('menumodel.exit'), icon: 'exit', separatorBefore: true },
      ],
    },
    {
      id: 'view',
      label: t('menumodel.view'),
      mnemonic: 'v',
      align: 'start',
      items: [
        {
          id: 'mapLayout',
          label: t('menumodel.mapLayout'),
          icon: 'map',
          children: [
            { id: 'mapSidebar', label: t('menumodel.mapSidebar'), icon: 'mapSidebar', role: 'menuitemradio' },
            { id: 'mapPip', label: t('menumodel.pictureInPicture'), icon: 'mapPip', role: 'menuitemradio' },
            { id: 'mapOff', label: t('menumodel.mapOff'), icon: 'mapOff', role: 'menuitemradio' },
          ],
        },
        { id: 'settings', label: t('menumodel.mapSettings'), icon: 'mapAppearance' },
        {
          id: 'reviewTelemetry',
          label: t('menumodel.liveTelemetry'),
          icon: 'telemetry',
          submenuLabel: t('menumodel.liveTelemetryPlacement'),
          children: [
            {
              id: 'reviewTelemetryOutside',
              label: t('menumodel.liveTelemetryOutside'),
              icon: 'telemetryOutside',
              role: 'menuitemradio',
            },
            {
              id: 'reviewTelemetryMap',
              label: t('menumodel.liveTelemetryMap'),
              icon: 'telemetryMap',
              role: 'menuitemradio',
            },
            {
              id: 'reviewTelemetryFootage',
              label: t('menumodel.liveTelemetryFootage'),
              icon: 'telemetryFootage',
              role: 'menuitemradio',
            },
          ],
        },
        { id: 'appSettings', label: t('settings.menu'), icon: 'settings', separatorBefore: true },
      ],
    },
    {
      id: 'help',
      label: t('menumodel.help'),
      mnemonic: 'h',
      align: 'end',
      items: [
        { id: 'documentation', label: t('menumodel.manual'), icon: 'help' },
        { id: 'about', label: t('menumodel.about'), icon: 'info', separatorBefore: true },
      ],
    },
  ];
}

export const MENU_BAR = menuBar(tEnglish);

export interface MenuFlags {
  hasRecording: boolean;
  hasGps?: boolean;
  opening: boolean;
}

export function itemEnabled(id: MenuItemId, flags: MenuFlags): boolean {
  const hasGps = flags.hasRecording && flags.hasGps !== false;
  switch (id) {
    case 'open':
    case 'openFolder':
      return !flags.opening;
    case 'exportVideo':
    case 'exportTelemetry':
      return hasGps && !flags.opening;
    case 'mapLayout':
    case 'mapSidebar':
    case 'mapPip':
    case 'mapOff':
      return hasGps;
    case 'appSettings':
    case 'reviewTelemetry':
    case 'reviewTelemetryOutside':
    case 'reviewTelemetryFootage':
    case 'reviewTelemetryMap':
    case 'settings':
      // Map appearance and Review telemetry preferences are live from startup.
      return true;
    case 'exit':
    case 'documentation':
    case 'about':
      return true;
  }
}

export function menuOf(id: MenuId, defs: readonly MenuDef[] = MENU_BAR): MenuDef {
  const menu = defs.find((def) => def.id === id);
  if (!menu) throw new Error(`unknown menu: ${id}`);
  return menu;
}
