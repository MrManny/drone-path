'use client';

import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Columns2,
  EyeOff,
  HardDrive,
  PictureInPicture2,
  WifiOff,
} from 'lucide-react';

import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightDto } from '../../shared/ipc.js';
import type { ReviewMapMode } from '../lib/layout.js';
import { useTranslation } from '../lib/i18n.js';
import styles from './PlayerHeader.module.css';

export interface PlayerHeaderProps {
  fileName: string;
  filePath: string;
  offline: boolean;
  flight?: ArchiveFlightDto | null;
  onReturnToAtlas?: () => void;
  onSelectClip?: (clipPath: string) => void;
  mapMode: ReviewMapMode;
  effectiveMapMode: ReviewMapMode;
  narrowWindow: boolean;
  hasMap: boolean;
  onChangeMapMode?: (mode: ReviewMapMode) => void;
}

export function PlayerHeader({
  fileName,
  filePath,
  offline,
  flight = null,
  onReturnToAtlas,
  onSelectClip,
  mapMode,
  effectiveMapMode,
  narrowWindow,
  hasMap,
  onChangeMapMode,
}: PlayerHeaderProps) {
  const t = useTranslation();
  const clips = flight?.clips ?? [];
  const currentIndex = clips.findIndex((clip) => clip.path === filePath);
  const hasMultipleClips = clips.length > 1 && currentIndex >= 0;
  const prevClip = hasMultipleClips && currentIndex > 0 ? clips[currentIndex - 1] : null;
  const nextClip =
    hasMultipleClips && currentIndex < clips.length - 1 ? clips[currentIndex + 1] : null;
  const flightLabel = flight
    ? flight.startMs
      ? new Date(flight.startMs).toLocaleDateString(undefined, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      : flight.flightId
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
        <span
          className={`${styles.statusPill} ${offline ? styles.statusOffline : styles.statusOnline}`}
          title={offline ? t('playerHeader.offlineHint') : t('playerHeader.onlineHint')}
        >
          {offline ? (
            <>
              <WifiOff size={13} aria-hidden="true" />
              <span>{t('playerHeader.offline')}</span>
            </>
          ) : (
            <>
              <HardDrive size={13} aria-hidden="true" />
              <span>{t('playerHeader.online')}</span>
            </>
          )}
        </span>

        {hasMap && onChangeMapMode ? (
          <div
            className={styles.layoutGroup}
            role="group"
            aria-label={t('playerHeader.mapLayout')}
          >
            <button
              type="button"
              className={styles.layoutBtn}
              aria-pressed={effectiveMapMode === 'sidebar'}
              disabled={narrowWindow}
              title={
                narrowWindow
                  ? t('playerHeader.sideBySideCollapsedHint')
                  : t('playerHeader.sideBySideHint')
              }
              aria-label={t('playerHeader.sideBySide')}
              onClick={() => onChangeMapMode('sidebar')}
            >
              <Columns2 size={14} aria-hidden="true" />
              <span className={styles.layoutLabel}>{t('playerHeader.sideBySide')}</span>
            </button>
            <button
              type="button"
              className={styles.layoutBtn}
              aria-pressed={effectiveMapMode === 'pip'}
              title={
                narrowWindow && mapMode === 'sidebar'
                  ? t('playerHeader.sideBySideCollapsedHint')
                  : t('playerHeader.pipHint')
              }
              aria-label={t('playerHeader.pip')}
              onClick={() => onChangeMapMode('pip')}
            >
              <PictureInPicture2 size={14} aria-hidden="true" />
              <span className={styles.layoutLabel}>{t('playerHeader.pip')}</span>
            </button>
            <button
              type="button"
              className={styles.layoutBtn}
              aria-pressed={effectiveMapMode === 'off'}
              title={t('playerHeader.mapOffHint')}
              aria-label={t('playerHeader.mapOff')}
              onClick={() => onChangeMapMode('off')}
            >
              <EyeOff size={14} aria-hidden="true" />
              <span className={styles.layoutLabel}>{t('playerHeader.mapOff')}</span>
            </button>
          </div>
        ) : null}
      </div>
    </header>
  );
}
