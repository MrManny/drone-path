'use client';

import { useEffect, useRef } from 'react';
import { ChevronDown, MapPin, Play, Share2 } from 'lucide-react';

import type { StructuredError } from '../../shared/errors.js';
import { AppIcon } from '../icons/AppIcon.js';
import { useTranslation } from '../lib/i18n.js';
import { FoldersPopover } from './FoldersPopover.js';
import type { NoticeAction } from './Notice.js';

export type WorkspaceMode = 'atlas' | 'player' | 'share';

export interface DesktopTopBarProps {
  mode: WorkspaceMode;
  onModeChange: (mode: WorkspaceMode) => void;
  roots: readonly string[];
  offlineRoots: ReadonlySet<string>;
  folderClipCounts: ReadonlyMap<string, number>;
  totalLibraryFlights: number;
  totalLibraryClips: number;
  offlineCount: number;
  scanning: boolean;
  pruning: boolean;
  lastPrunedCount: number | null;
  error: StructuredError | null;
  errorAction?: NoticeAction;
  foldersOpen: boolean;
  onToggleFolders: () => void;
  onCloseFolders: () => void;
  onAddFolder: () => void;
  onRemoveFolder: (dir: string) => void;
  onRescan: (targetRoots?: string[]) => void;
  onPruneOffline: () => Promise<number | null>;
  onDismissPruneStatus: () => void;
  onDismissError: () => void;
}

export function DesktopTopBar({
  mode,
  onModeChange,
  roots,
  offlineRoots,
  folderClipCounts,
  totalLibraryFlights,
  totalLibraryClips,
  offlineCount,
  scanning,
  pruning,
  lastPrunedCount,
  error,
  errorAction,
  foldersOpen,
  onToggleFolders,
  onCloseFolders,
  onAddFolder,
  onRemoveFolder,
  onRescan,
  onPruneOffline,
  onDismissPruneStatus,
  onDismissError,
}: DesktopTopBarProps) {
  const t = useTranslation();
  const foldersBtnRef = useRef<HTMLButtonElement>(null);
  const wasFoldersOpenRef = useRef(false);
  const hasFolders = roots.length > 0;

  useEffect(() => {
    if (foldersOpen && !hasFolders) {
      onCloseFolders();
    }
  }, [foldersOpen, hasFolders, onCloseFolders]);

  useEffect(() => {
    if (wasFoldersOpenRef.current && !foldersOpen && document.activeElement === document.body) {
      foldersBtnRef.current?.focus();
    }
    wasFoldersOpenRef.current = foldersOpen;
  }, [foldersOpen]);

  const modes: ReadonlyArray<{ id: WorkspaceMode; label: string; icon: typeof MapPin }> = [
    { id: 'atlas', label: t('shell.modeAtlas'), icon: MapPin },
    { id: 'player', label: t('shell.modePlayer'), icon: Play },
    { id: 'share', label: t('shell.modeShare'), icon: Share2 },
  ];

  const flightsText = t('shell.flightCount', { count: totalLibraryFlights });
  const clipsText = t('shell.clipCount', { count: totalLibraryClips });

  return (
    <header className="desktop-topbar">
      <button
        type="button"
        className="desktop-topbar-brand"
        onClick={() => onModeChange('atlas')}
      >
        <span className="desktop-topbar-brand-mark" aria-hidden="true">
          <AppIcon size={36} />
        </span>
        <span className="desktop-topbar-brand-name">{t('app.title')}</span>
      </button>

      <nav className="desktop-mode-switcher" role="tablist" aria-label={t('shell.modesLabel')}>
        {modes.map(({ id, label, icon: Icon }) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`desktop-mode-tab${active ? ' is-active' : ''}`}
              onClick={() => onModeChange(id)}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      <div className="desktop-topbar-right">
        {hasFolders ? (
          <>
            <button
              ref={foldersBtnRef}
              type="button"
              className={`desktop-folders-trigger${foldersOpen ? ' is-open' : ''}`}
              aria-haspopup="dialog"
              aria-expanded={foldersOpen}
              onClick={onToggleFolders}
            >
              <span className="desktop-folders-trigger-label">
                <span>{t('shell.foldersButton', { count: roots.length })}</span>
                <ChevronDown size={12} aria-hidden="true" />
              </span>
              <span className="desktop-folders-trigger-summary">
                {t('shell.librarySummary', { flights: flightsText, clips: clipsText })}
              </span>
            </button>

            {foldersOpen ? (
              <FoldersPopover
                roots={roots}
                offlineRoots={offlineRoots}
                folderClipCounts={folderClipCounts}
                offlineCount={offlineCount}
                scanning={scanning}
                pruning={pruning}
                lastPrunedCount={lastPrunedCount}
                error={error}
                errorAction={errorAction}
                anchorRef={foldersBtnRef}
                onAddFolder={onAddFolder}
                onRemoveFolder={onRemoveFolder}
                onRescan={onRescan}
                onPruneOffline={onPruneOffline}
                onDismissPruneStatus={onDismissPruneStatus}
                onDismissError={onDismissError}
                onClose={onCloseFolders}
              />
            ) : null}
          </>
        ) : null}
      </div>
    </header>
  );
}
