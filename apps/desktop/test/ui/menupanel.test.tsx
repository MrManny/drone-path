// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

import type { MenuPanelProps } from '../../ui/components/MenuPanel.js';
import { ICONS, MenuPanel } from '../../ui/components/MenuPanel.js';
import type { MenuFlags } from '../../ui/lib/menumodel.js';
import { menuOf } from '../../ui/lib/menumodel.js';

afterEach(cleanup);

const LOADED: MenuFlags = { hasRecording: true, opening: false };
const EMPTY: MenuFlags = { hasRecording: false, opening: false };

function renderPanel(overrides: Partial<MenuPanelProps> = {}) {
  const onHoverRow = vi.fn();
  const onActivateRow = vi.fn();
  render(
    <MenuPanel
      menu={menuOf('file')}
      active={null}
      flags={LOADED}
      onHoverRow={onHoverRow}
      onActivateRow={onActivateRow}
      {...overrides}
    />,
  );
  return { onHoverRow, onActivateRow };
}

describe('MenuPanel', () => {
  it('lays the File rows out in acceptance order with separators', () => {
    renderPanel();
    const panel = screen.getByRole('menu', { name: 'File' });
    const rows = [...panel.querySelectorAll('.menu-row')].map((row) => row.textContent);
    expect(rows).toEqual(['Open…Ctrl+O', 'Open folder…', 'Export map video…', 'Export telemetry…', 'Exit']);
    const order = [...panel.querySelectorAll('.menu-row, .menu-separator')].map((el) =>
      el.classList.contains('menu-separator') ? '—' : (el.textContent ?? ''),
    );
    expect(order).toEqual([
      'Open…Ctrl+O',
      'Open folder…',
      'Export map video…',
      'Export telemetry…',
      '—',
      'Exit',
    ]);
  });

  it('disables the recording-bound rows without a recording and keeps the rest live', () => {
    renderPanel({ flags: EMPTY });
    const panel = screen.getByRole('menu', { name: 'File' });
    const state = Object.fromEntries(
      [...panel.querySelectorAll<HTMLButtonElement>('.menu-row')].map((row) => [
        row.textContent,
        row.getAttribute('aria-disabled') === 'true',
      ]),
    );
    expect(state).toEqual({
      'Open…Ctrl+O': false,
      'Open folder…': false,
      'Export map video…': true,
      'Export telemetry…': true,
      Exit: false,
    });
  });

  it('marks only the active row', () => {
    renderPanel({ active: 2 });
    const panel = screen.getByRole('menu', { name: 'File' });
    const active = [...panel.querySelectorAll('.menu-row.active')].map((row) => row.textContent);
    expect(active).toEqual(['Export map video…']);
  });

  it('reports the hovered and clicked row index', () => {
    const { onHoverRow, onActivateRow } = renderPanel();
    const panel = screen.getByRole('menu', { name: 'File' });
    const rows = [...panel.querySelectorAll('.menu-row')];
    fireEvent.mouseEnter(rows[2]);
    fireEvent.click(rows[2]);
    expect(onHoverRow).toHaveBeenCalledWith(2);
    expect(onActivateRow).toHaveBeenCalledWith(2);
  });

  it('renders nested placement subitems when the Live telemetry submenu is open', () => {
    const onHoverSubRow = vi.fn();
    const onActivateSubRow = vi.fn();
    renderPanel({
      menu: menuOf('view'),
      active: 2,
      submenu: 2,
      subActive: 1,
      checkedItems: { reviewTelemetry: true, reviewTelemetryMap: true },
      onHoverSubRow,
      onActivateSubRow,
    });
    const submenu = screen.getByRole('menu', { name: 'Live telemetry placement' });
    const subRows = [...submenu.querySelectorAll('.menu-row')];
    expect(subRows.map((row) => row.textContent)).toEqual([
      'Outside footage and map',
      'On map',
      'On footage',
    ]);
    fireEvent.mouseEnter(subRows[2]);
    fireEvent.click(subRows[2]);
    expect(onHoverSubRow).toHaveBeenCalledWith(2, 2);
    expect(onActivateSubRow).toHaveBeenCalledWith(2, 2);
  });

  it('wires every menu icon id to its intended glyph', () => {
    expect(ICONS).toEqual({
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
    });
  });
});
