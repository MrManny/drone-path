'use client';

import { useCallback, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

import type { Dialogs } from '../hooks/useDialogs.js';
import type { PlayerActionHandlers } from '../hooks/usePlayerHotkeys.js';
import { usePlayerHotkeys } from '../hooks/usePlayerHotkeys.js';
import type { HotkeyAction } from '../lib/hotkeys.js';
import type { MenuItemId } from '../lib/menumodel.js';
import { MenuBar } from './MenuBar.js';
import { TimelinePanel } from './TimelinePanel.js';
import type { TimelinePanelProps } from './TimelinePanel.js';
import { TransportBar } from './TransportBar.js';
import type { TransportBarProps } from './TransportBar.js';
import { WorkspaceHeader } from './WorkspaceHeader.js';

interface WorkspaceShellProps {
  hasRecording: boolean;
  opening: boolean;
  durationSec: number | null;
  dialogs: Dialogs;
  onCloseLocalOverlay?: () => void;
  onOpen: () => void;
  onOpenFolder?: () => void;
  onHelp: () => void;
  onExit: () => void;
  sidebarCollapsed?: boolean;
  sidebarId?: string;
  onToggleSidebar?: () => void;
  onBackToMap?: () => void;
  showFooterControls?: boolean;
  itemTitles?: Partial<Record<MenuItemId, string>>;
  checkedItems?: Partial<Record<MenuItemId, boolean>>;
  extraActions?: Partial<Record<MenuItemId, () => void>>;
  hotkeyHandlers?: Omit<PlayerActionHandlers, 'openRecording' | 'closeOverlay'>;
  hotkeyTiming?: { fps: number; frames: number };
  mainStyle?: CSSProperties;
  stage: ReactNode | ((dispatch: (action: HotkeyAction) => void) => ReactNode);
  transport?: Omit<TransportBarProps, 'dispatch'>;
  timeline?: Omit<TimelinePanelProps, 'dispatch'>;
  children?: ReactNode;
}

export function WorkspaceShell({
  hasRecording,
  opening,
  durationSec,
  dialogs,
  onCloseLocalOverlay,
  onOpen,
  onOpenFolder,
  onHelp,
  onExit,
  sidebarCollapsed,
  sidebarId,
  onToggleSidebar,
  onBackToMap,
  showFooterControls = true,
  itemTitles,
  checkedItems,
  extraActions,
  hotkeyHandlers,
  hotkeyTiming,
  mainStyle,
  stage,
  transport,
  timeline,
  children,
}: WorkspaceShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { active, dispatchDialog } = dialogs;
  const modalOpen = dialogs.modalOpen || onCloseLocalOverlay !== undefined;
  const mapAppearanceOpen = active === 'map-appearance';

  const toggleMapAppearance = useCallback(() => {
    dispatchDialog({ type: mapAppearanceOpen ? 'close' : 'openMapAppearance' });
  }, [mapAppearanceOpen, dispatchDialog]);

  const closeOverlay = useCallback(() => {
    if (onCloseLocalOverlay) onCloseLocalOverlay();
    else dispatchDialog({ type: 'close' });
  }, [dispatchDialog, onCloseLocalOverlay]);

  const dispatch = usePlayerHotkeys(
    {
      ...hotkeyHandlers,
      openRecording: onOpen,
      closeOverlay,
    },
    {
      modalOpen,
      menuOpen,
      fps: hotkeyTiming?.fps,
      frames: hotkeyTiming?.frames,
    },
  );

  const menuActions: Partial<Record<MenuItemId, () => void>> = {
    open: onOpen,
    openFolder: onOpenFolder,
    appSettings: () => dispatchDialog({ type: 'openSettings' }),
    settings: toggleMapAppearance,
    documentation: onHelp,
    about: () => dispatchDialog({ type: 'openAbout' }),
    exit: onExit,
    ...extraActions,
  };

  return (
    <div className="workspace">
      <MenuBar
        hasRecording={hasRecording}
        opening={opening}
        modalOpen={modalOpen}
        itemTitles={itemTitles}
        checkedItems={checkedItems}
        onActivate={(item) => menuActions[item]?.()}
        onMenuOpenChange={setMenuOpen}
      />
      <WorkspaceHeader
        durationSec={durationSec}
        sidebarCollapsed={sidebarCollapsed}
        sidebarId={sidebarId}
        onToggleSidebar={onToggleSidebar}
        onBackToMap={onBackToMap}
      />
      <main className="workspace-main" style={mainStyle}>
        {typeof stage === 'function' ? stage(dispatch) : stage}
        {showFooterControls ? (
          <>
            {transport ? <TransportBar dispatch={dispatch} {...transport} /> : <TransportBar disabled />}
            {timeline ? <TimelinePanel {...timeline} /> : <TimelinePanel disabled />}
          </>
        ) : null}
      </main>
      {children}
    </div>
  );
}
