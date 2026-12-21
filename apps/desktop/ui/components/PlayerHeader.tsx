'use client';

import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Layers,
  Map,
} from 'lucide-react';

import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightDto } from '../../shared/ipc.js';
import type { ReviewMapMode } from '../lib/layout.js';
import { useTranslation } from '../lib/i18n.js';
import type { PlayerInspectorTab } from './PlayerInspector.js';
import styles from './PlayerHeader.module.css';

export interface PlayerHeaderProps {
  fileName: string;
  filePath: string;
  flight?: ArchiveFlightDto | null;
  onReturnToAtlas?: () => void;
  onSelectClip?: (clipPath: string) => void;
  mapMode: ReviewMapMode;
  effectiveMapMode: ReviewMapMode;
  narrowWindow: boolean;
  hasMap: boolean;
  onChangeMapMode?: (mode: ReviewMapMode) => void;
  activeInspectorTab: PlayerInspectorTab | null;
  onToggleInspectorTab?: (tab: PlayerInspectorTab) => void;
}

export function PlayerHeader({
  fileName,
  filePath,
  flight = null,
  onReturnToAtlas,
  onSelectClip,
  mapMode,
  effectiveMapMode,
  narrowWindow,
  hasMap,
  onChangeMapMode,
  activeInspectorTab,
  onToggleInspectorTab,
}: PlayerHeaderProps) {
  const t = useTranslation();
  const clips = flight?.clips ?? [];
  const currentIndex = clips.findIndex((clip) => clip.path === filePath);
  const hasMultipleClips = clips.length > 1 && currentIndex >= 0;
  const prevClip = hasMultipleClips && currentIndex > 0 ? clips[currentIndex - 1] : null;
  const nextClip =
    hasMultipleClips && currentIndex < clips.length - 1 ? clips[currentIndex + 1] : null;
  const flightLabel = flight
    ? (flight.name ??
      (flight.startMs
        ? new Date(flight.startMs).toLocaleDateString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          })
        : flight.flightId))
    : null;

  return (
    <header className={styles.header} aria-label={t('playerHeader.regionLabel')}>
      <div className={styles.breadcrumb}>
        {onReturnToAtlas ? (
          <button
            type="button"
            className={styles.backBtn}
            onClick={onReturnToAtlas}
            aria-label={t('playerHeader.backToAtlas')}
            title={t('playerHeader.backToAtlas')}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>{t('shell.modeAtlas')}</span>
          </button>
        ) : null}

        {flightLabel ? (
          <>
            {onReturnToAtlas ? (
              <span className={styles.sep} aria-hidden="true">
                /
              </span>
            ) : null}
            <span className={styles.flightName} title={flightLabel}>
              {flightLabel}
            </span>
          </>
        ) : null}

        <span className={styles.sep} aria-hidden="true">
          /
        </span>

        {hasMultipleClips && onSelectClip ? (
          <div className={styles.switcher}>
            <span
              className={styles.clipCount}
              aria-label={t('playerHeader.clipPosition', {
                current: currentIndex + 1,
                total: clips.length,
              })}
            >
              {currentIndex + 1}/{clips.length}
            </span>
            <button
              type="button"
              className={styles.navBtn}
              disabled={!prevClip}
              onClick={() => {
                if (prevClip) onSelectClip(prevClip.path);
              }}
              aria-label={t('playerHeader.previousClip')}
              title={
                prevClip
                  ? `${t('playerHeader.previousClip')}: ${leafName(prevClip.path)}`
                  : t('playerHeader.previousClip')
              }
            >
              <ChevronLeft size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={styles.navBtn}
              disabled={!nextClip}
              onClick={() => {
                if (nextClip) onSelectClip(nextClip.path);
              }}
              aria-label={t('playerHeader.nextClip')}
              title={
                nextClip
                  ? `${t('playerHeader.nextClip')}: ${leafName(nextClip.path)}`
                  : t('playerHeader.nextClip')
              }
            >
              <ChevronRight size={14} aria-hidden="true" />
            </button>
            <select
              className={styles.clipSelect}
              aria-label={t('playerHeader.selectClip')}
              value={filePath}
              onChange={(event) => onSelectClip(event.currentTarget.value)}
            >
              {clips.map((clip, idx) => (
                <option key={clip.path} value={clip.path}>
                  {`${idx + 1}/${clips.length} · ${leafName(clip.path)}${clip.availability === 'offline' ? ` (${t('playerHeader.offline')})` : ''}`}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <span className={styles.clipFileName} title={fileName}>
            {fileName}
          </span>
        )}
      </div>

      <div className={styles.controls}>
        {hasMap && onChangeMapMode ? (
          <label
            className={styles.layoutSelectWrap}
            title={
              narrowWindow && mapMode === 'sidebar'
                ? t('playerHeader.sideBySideCollapsedHint')
                : undefined
            }
          >
            <Map size={14} aria-hidden="true" className={styles.layoutIcon} />
            <select
              className={styles.layoutSelect}
              aria-label={t('playerHeader.mapLayout')}
              value={effectiveMapMode}
              onChange={(event) =>
                onChangeMapMode(event.currentTarget.value as ReviewMapMode)
              }
            >
              <option value="sidebar" disabled={narrowWindow}>
                {t('playerHeader.sideBySide')}
              </option>
              <option value="pip">{t('playerHeader.pip')}</option>
              <option value="off">{t('playerHeader.mapOff')}</option>
            </select>
          </label>
        ) : null}

        {onToggleInspectorTab ? (
          <div className={styles.inspectorToggles}>
            <button
              type="button"
              className={styles.inspectorToggle}
              aria-expanded={activeInspectorTab === 'shots'}
              aria-pressed={activeInspectorTab === 'shots'}
              onClick={() => onToggleInspectorTab('shots')}
            >
              <Layers size={14} aria-hidden="true" />
              <span>{t('playerHeader.shots')}</span>
            </button>
            <button
              type="button"
              className={styles.inspectorToggle}
              aria-expanded={activeInspectorTab === 'studio'}
              aria-pressed={activeInspectorTab === 'studio'}
              onClick={() => onToggleInspectorTab('studio')}
            >
              <Map size={14} aria-hidden="true" />
              <span>{t('playerHeader.mapStudio')}</span>
            </button>
          </div>
        ) : null}
      </div>
    </header>
  );
}
