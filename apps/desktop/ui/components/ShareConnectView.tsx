'use client';

import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Check, ChevronDown, FolderOpen, X } from 'lucide-react';

import type { MapStyle } from 'drone-path-engine/config';
import { classifyError, fromIpcFailure, leafName } from '../../shared/errors.js';
import type { StructuredError } from '../../shared/errors.js';
import type { ArchiveExportFormat, ArchiveFlightDto } from '../../shared/ipc.js';
import { useReplaceConfirm } from '../hooks/useReplaceConfirm.js';
import { appBridge } from '../lib/backend.js';
import { useTranslation } from '../lib/i18n.js';
import {
  applyPrivacyRadius,
  buildShareExportRequest,
  clampPrivacyRadiusM,
  COMBINED_TRACK_FORMATS,
  countFlightTags,
  DEFAULT_PRIVACY_RADIUS_M,
  filterFlightsByTag,
  formatFromOutputPath,
  MAX_PRIVACY_RADIUS_M,
  MIN_PRIVACY_RADIUS_M,
  preparePrivacyPreview,
  PRIVACY_RADIUS_STEP_M,
  RECOMMENDED_PRIVACY_RADIUS_M,
  resolveShareScope,
} from '../lib/sharetracks.js';
import type { CombinedTrackFormat, ShareScopeKind } from '../lib/sharetracks.js';
import { ConfirmReplaceDialog } from './ConfirmReplaceDialog.js';
import { ConnectAiAssistantsView } from './ConnectAiAssistantsView.js';
import { ErrorNotice } from './ErrorNotice.js';
import { Notice } from './Notice.js';
import { SharePrivacyMap } from './SharePrivacyMap.js';

export type ShareSubTab = 'tracks' | 'assistants';

export interface ShareConnectViewProps {
  allFlights: readonly ArchiveFlightDto[];
  atlasFlights: readonly ArchiveFlightDto[];
  atlasExportFlightIds?: string[];
  atlasExportClipPaths?: string[];
  selectedClipPath: string | null;
  initialScope?: ShareScopeKind;
  initialSelectedFlightIds?: readonly string[];
  initialRequestNonce?: number;
  scanning: boolean;
  hasFolders: boolean;
  mapStyle: MapStyle;
  dateFormat: Intl.DateTimeFormat;
  onAddFolder: () => void;
}

type OpenPopover = 'tag' | 'selected' | null;

function flightLabel(flight: ArchiveFlightDto): string {
  if (flight.name) return flight.name;
  const first = flight.clips[0];
  return first ? leafName(first.path) : flight.flightId;
}

export function ShareConnectView({
  allFlights,
  atlasFlights,
  atlasExportFlightIds,
  atlasExportClipPaths,
  selectedClipPath,
  initialScope,
  initialSelectedFlightIds,
  initialRequestNonce = 0,
  scanning,
  hasFolders,
  mapStyle,
  dateFormat,
  onAddFolder,
}: ShareConnectViewProps) {
  const t = useTranslation();
  const baseId = useId();
  const sliderId = `${baseId}-privacy-radius`;
  const gazeHelpId = `${baseId}-gaze-help`;

  const [subTab, setSubTab] = useState<ShareSubTab>('tracks');
  const [scope, setScope] = useState<ShareScopeKind>(initialScope ?? 'all');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedFlightIds, setSelectedFlightIds] = useState<ReadonlySet<string>>(() => {
    if (initialSelectedFlightIds && initialSelectedFlightIds.length > 0) {
      return new Set(initialSelectedFlightIds);
    }
    if (selectedClipPath) {
      const owner = allFlights.find((flight) =>
        flight.clips.some((clip) => clip.path === selectedClipPath),
      );
      if (owner) return new Set([owner.flightId]);
    }
    return new Set();
  });
  const [openPopover, setOpenPopover] = useState<OpenPopover>(null);
  const [redactRadiusM, setRedactRadiusM] = useState<number>(DEFAULT_PRIVACY_RADIUS_M);
  const [trackFormat, setTrackFormat] = useState<CombinedTrackFormat>('gpx');
  const [offlineHtml, setOfflineHtml] = useState(false);
  const [includeGaze, setIncludeGaze] = useState(true);
  const [exportingFormat, setExportingFormat] = useState<ArchiveExportFormat | null>(null);
  const [lastExportedPath, setLastExportedPath] = useState<string | null>(null);
  const [exportError, setExportError] = useState<StructuredError | null>(null);

  const { promptPath: replacePromptPath, confirmReplace, answerReplace } = useReplaceConfirm();
  const scopeBarRef = useRef<HTMLDivElement>(null);

  // Sync incoming navigation requests (e.g. "Export flight track" from Atlas) without an effect.
  const [appliedNonce, setAppliedNonce] = useState<number>(initialRequestNonce);
  if (initialRequestNonce !== appliedNonce) {
    setAppliedNonce(initialRequestNonce);
    setSubTab('tracks');
    if (initialScope) setScope(initialScope);
    if (initialSelectedFlightIds) {
      setSelectedFlightIds(new Set(initialSelectedFlightIds));
    }
  }

  const tagOptions = useMemo(() => countFlightTags(allFlights), [allFlights]);

  const validFlightIds = useMemo(
    () => new Set(allFlights.map(({ flightId }) => flightId)),
    [allFlights],
  );
  const activeSelectedFlightIds = useMemo(() => {
    const next = new Set<string>();
    for (const id of selectedFlightIds) {
      if (validFlightIds.has(id)) next.add(id);
    }
    return next;
  }, [selectedFlightIds, validFlightIds]);

  const activeSelectedTag = useMemo(() => {
    if (selectedTag && tagOptions.some((option) => option.tag.toLowerCase() === selectedTag.toLowerCase())) {
      return selectedTag;
    }
    return tagOptions[0]?.tag ?? null;
  }, [selectedTag, tagOptions]);

  const tagScopeCount = useMemo(
    () => (activeSelectedTag ? filterFlightsByTag(allFlights, activeSelectedTag).length : 0),
    [activeSelectedTag, allFlights],
  );

  const resolvedScope = useMemo(
    () =>
      resolveShareScope({
        scope,
        allFlights,
        atlasFlights,
        atlasExportFlightIds,
        atlasExportClipPaths,
        selectedTag: activeSelectedTag,
        selectedFlightIds: activeSelectedFlightIds,
      }),
    [
      activeSelectedFlightIds,
      activeSelectedTag,
      allFlights,
      atlasExportClipPaths,
      atlasExportFlightIds,
      atlasFlights,
      scope,
    ],
  );

  const scopeSummary = useMemo(() => {
    switch (scope) {
      case 'all':
        return t('shareConnect.scopeAll', { count: allFlights.length });
      case 'atlas':
        return t('shareConnect.scopeAtlas', { count: atlasFlights.length });
      case 'tag':
        return activeSelectedTag
          ? t('shareConnect.scopeTagSelected', { tag: activeSelectedTag, count: tagScopeCount })
          : t('shareConnect.scopeByTag');
      case 'selected':
        return t('shareConnect.scopeSelected', { count: activeSelectedFlightIds.size });
    }
  }, [
    activeSelectedFlightIds.size,
    activeSelectedTag,
    allFlights.length,
    atlasFlights.length,
    scope,
    t,
    tagScopeCount,
  ]);

  useEffect(() => {
    if (!openPopover) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (scopeBarRef.current && !scopeBarRef.current.contains(event.target as Node)) {
        setOpenPopover(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpenPopover(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openPopover]);

  const toggleFlightSelection = useCallback((flightId: string) => {
    setSelectedFlightIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(flightId)) next.add(flightId);
      return next;
    });
  }, []);

  const redacted = redactRadiusM > 0;
  const endpointFlights = useMemo(() => {
    const byId = new Map(allFlights.map((flight) => [flight.flightId, flight]));
    return resolvedScope.flights.map((flight) => byId.get(flight.flightId) ?? flight);
  }, [allFlights, resolvedScope.flights]);
  const privacyPreviewSource = useMemo(
    () => preparePrivacyPreview(resolvedScope.flights, endpointFlights),
    [endpointFlights, resolvedScope.flights],
  );
  // Slider drags only re-mask at the radius React can keep up with; the map and warning follow it.
  const previewRadiusM = useDeferredValue(redactRadiusM);
  const privacyPreview = useMemo(
    () => applyPrivacyRadius(privacyPreviewSource, previewRadiusM),
    [previewRadiusM, privacyPreviewSource],
  );
  const allPointsRedacted =
    previewRadiusM > 0 && privacyPreview.totalPoints > 0 && privacyPreview.keptPointCount === 0;
  const exportBlockedReason = scanning
    ? t('archiveWorkspace.exportWaitForScan')
    : resolvedScope.flights.length === 0
      ? allFlights.length === 0
        ? t('archiveWorkspace.exportNoRecordings')
        : t('archiveWorkspace.exportNoMatches')
      : undefined;
  const exportDisabled = exportingFormat !== null || exportBlockedReason !== undefined;

  const runExport = useCallback(
    async (requestedFormat: ArchiveExportFormat) => {
      if (exportDisabled) return;
      setExportError(null);
      setLastExportedPath(null);
      try {
        const bridge = appBridge();
        const pick = await bridge.pickArchiveExportOutput(requestedFormat);
        if (!pick.ok) {
          if (!pick.canceled) setExportError(fromIpcFailure(pick));
          return;
        }
        if (pick.exists && !(await confirmReplace(pick.path))) {
          return;
        }

        const targetFormat = formatFromOutputPath(pick.path, requestedFormat);
        setExportingFormat(targetFormat);
        const request = buildShareExportRequest({
          outPath: pick.path,
          format: targetFormat,
          resolvedScope,
          redactRadiusM,
          offline: offlineHtml,
          includeGaze,
        });
        const result = await bridge.exportArchive(request);
        if (!result.ok) {
          setExportError(fromIpcFailure(result));
          return;
        }
        setLastExportedPath(pick.path);
      } catch (error) {
        setExportError(classifyError(error));
      } finally {
        setExportingFormat(null);
      }
    },
    [
      confirmReplace,
      exportDisabled,
      includeGaze,
      offlineHtml,
      redactRadiusM,
      resolvedScope,
    ],
  );

  const handleRevealExport = useCallback(async () => {
    if (!lastExportedPath) return;
    setExportError(null);
    try {
      const result = await appBridge().revealExportOutput({ out: lastExportedPath });
      if (!result.ok) setExportError(fromIpcFailure(result));
    } catch (error) {
      setExportError(classifyError(error));
    }
  }, [lastExportedPath]);

  const formatCards: ReadonlyArray<{
    format: CombinedTrackFormat;
    title: string;
    subtitle: string;
  }> = [
    { format: 'gpx', title: 'GPX', subtitle: t('shareConnect.formatGpxHint') },
    { format: 'geojson', title: 'GeoJSON', subtitle: t('shareConnect.formatGeojsonHint') },
    { format: 'kml', title: 'KML', subtitle: t('shareConnect.formatKmlHint') },
    { format: 'kmz', title: 'KMZ', subtitle: t('shareConnect.formatKmzHint') },
  ];

  const sliderFillPercent =
    ((redactRadiusM - MIN_PRIVACY_RADIUS_M) / (MAX_PRIVACY_RADIUS_M - MIN_PRIVACY_RADIUS_M)) * 100;
  const recommendedTickPercent =
    ((RECOMMENDED_PRIVACY_RADIUS_M - MIN_PRIVACY_RADIUS_M) /
      (MAX_PRIVACY_RADIUS_M - MIN_PRIVACY_RADIUS_M)) *
    100;

  return (
    <section className="share-workspace" aria-label={t('shell.modeShare')}>
      <div className="share-subbar">
        <div className="share-subtabs" role="tablist" aria-label={t('shareConnect.sectionsLabel')}>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'tracks'}
            className={`share-subtab${subTab === 'tracks' ? ' is-active' : ''}`}
            onClick={() => setSubTab('tracks')}
          >
            {t('shareConnect.tabTracks')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'assistants'}
            className={`share-subtab${subTab === 'assistants' ? ' is-active' : ''}`}
            onClick={() => {
              setOpenPopover(null);
              setSubTab('assistants');
            }}
          >
            {t('shareConnect.tabAssistants')}
          </button>
        </div>

        {subTab === 'tracks' ? (
          <div className="share-scope-bar" ref={scopeBarRef}>
            <span className="share-scope-label">{t('shareConnect.scopeLabel')}</span>
            <div className="share-scope-pills" role="group" aria-label={t('shareConnect.scopeGroupLabel')}>
              <button
                type="button"
                aria-pressed={scope === 'all'}
                className={`share-scope-pill${scope === 'all' ? ' is-active' : ''}`}
                onClick={() => {
                  setScope('all');
                  setOpenPopover(null);
                }}
              >
                {t('shareConnect.scopeAll', { count: allFlights.length })}
              </button>

              <button
                type="button"
                aria-pressed={scope === 'atlas'}
                className={`share-scope-pill${scope === 'atlas' ? ' is-active' : ''}`}
                onClick={() => {
                  setScope('atlas');
                  setOpenPopover(null);
                }}
              >
                {t('shareConnect.scopeAtlas', { count: atlasFlights.length })}
              </button>

              <div className="share-scope-popover-anchor">
                <button
                  type="button"
                  aria-pressed={scope === 'tag'}
                  aria-haspopup="listbox"
                  aria-expanded={openPopover === 'tag'}
                  disabled={tagOptions.length === 0}
                  title={tagOptions.length === 0 ? t('shareConnect.noTagsHint') : undefined}
                  className={`share-scope-pill${scope === 'tag' ? ' is-active' : ''}`}
                  onClick={() => {
                    if (tagOptions.length === 0) return;
                    setScope('tag');
                    setOpenPopover((prev) => (prev === 'tag' ? null : 'tag'));
                  }}
                >
                  <span>
                    {scope === 'tag' && activeSelectedTag
                      ? t('shareConnect.scopeTagSelected', {
                          tag: activeSelectedTag,
                          count: tagScopeCount,
                        })
                      : t('shareConnect.scopeByTag')}
                  </span>
                  <ChevronDown size={13} aria-hidden="true" />
                </button>

                {openPopover === 'tag' ? (
                  <div
                    className="popover-surface share-scope-popover"
                    role="listbox"
                    aria-label={t('shareConnect.chooseTagLabel')}
                  >
                    {tagOptions.map(({ tag, flightCount }) => {
                      const chosen = activeSelectedTag?.toLowerCase() === tag.toLowerCase();
                      return (
                        <button
                          key={tag}
                          type="button"
                          role="option"
                          aria-selected={chosen}
                          className={`share-scope-option${chosen ? ' is-selected' : ''}`}
                          onClick={() => {
                            setSelectedTag(tag);
                            setScope('tag');
                            setOpenPopover(null);
                          }}
                        >
                          <span className="share-scope-option-label">{tag}</span>
                          <span className="share-scope-option-meta">
                            {t('shell.flightCount', { count: flightCount })}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              <div className="share-scope-popover-anchor">
                <button
                  type="button"
                  aria-pressed={scope === 'selected'}
                  aria-haspopup="dialog"
                  aria-expanded={openPopover === 'selected'}
                  disabled={allFlights.length === 0}
                  className={`share-scope-pill${scope === 'selected' ? ' is-active' : ''}`}
                  onClick={() => {
                    setScope('selected');
                    setOpenPopover((prev) => (prev === 'selected' ? null : 'selected'));
                  }}
                >
                  <span>{t('shareConnect.scopeSelected', { count: activeSelectedFlightIds.size })}</span>
                  <ChevronDown size={13} aria-hidden="true" />
                </button>

                {openPopover === 'selected' ? (
                  <div
                    className="popover-surface share-scope-popover share-scope-popover-flights"
                    role="dialog"
                    aria-label={t('shareConnect.chooseFlightsLabel')}
                  >
                    <div className="share-scope-popover-header">
                      <span>{t('shareConnect.chooseFlightsLabel')}</span>
                      <div className="share-scope-popover-actions">
                        <button
                          type="button"
                          className="share-scope-mini-btn"
                          onClick={() =>
                            setSelectedFlightIds(new Set(allFlights.map(({ flightId }) => flightId)))
                          }
                        >
                          {t('shareConnect.selectAllFlights')}
                        </button>
                        <button
                          type="button"
                          className="share-scope-mini-btn"
                          onClick={() => setSelectedFlightIds(new Set())}
                        >
                          {t('shareConnect.clearSelectedFlights')}
                        </button>
                      </div>
                    </div>
                    <ul className="share-scope-flight-list">
                      {allFlights.map((flight) => {
                        const checked = activeSelectedFlightIds.has(flight.flightId);
                        const dateLabel =
                          typeof flight.startMs === 'number' && Number.isFinite(flight.startMs)
                            ? dateFormat.format(new Date(flight.startMs))
                            : t('archiveWorkspace.undated');
                        return (
                          <li key={flight.flightId}>
                            <label className="share-scope-flight-row">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleFlightSelection(flight.flightId)}
                              />
                              <span className="share-scope-flight-meta">
                                <span className="share-scope-flight-name">{flightLabel(flight)}</span>
                                <span className="share-scope-flight-sub">
                                  {dateLabel} · {t('shell.clipCount', { count: flight.clips.length })}
                                </span>
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          <p className="share-ai-subbar-note">{t('shareConnect.aiSubbarNote')}</p>
        )}
      </div>

      {subTab === 'tracks' ? (
        <div className="share-tracks-grid">
          <div className="share-preview-column">
            <SharePrivacyMap
              flights={resolvedScope.flights}
              preview={privacyPreview}
              scope={scope}
              scopeSummary={scopeSummary}
              redactRadiusM={previewRadiusM}
              style={mapStyle}
              hasFolders={hasFolders}
              onAddFolder={onAddFolder}
              onResetScope={() => setScope('all')}
            />

            <div className="share-slider-card">
              <div className="share-slider-header">
                <label className="share-slider-title" htmlFor={sliderId}>
                  {t('shareConnect.privacySliderLabel')}
                </label>
                <span
                  className={`share-slider-readout${redacted ? ' is-active' : ''}`}
                  aria-live="polite"
                >
                  {redacted
                    ? t('shareConnect.privacyRadiusReadout', { radius: redactRadiusM })
                    : t('shareConnect.privacyRadiusOff')}
                </span>
              </div>

              <input
                id={sliderId}
                type="range"
                className="share-privacy-slider"
                min={MIN_PRIVACY_RADIUS_M}
                max={MAX_PRIVACY_RADIUS_M}
                step={PRIVACY_RADIUS_STEP_M}
                value={redactRadiusM}
                style={{ '--slider-fill': `${sliderFillPercent}%` } as CSSProperties}
                aria-valuetext={
                  redacted
                    ? t('shareConnect.privacyRadiusReadout', { radius: redactRadiusM })
                    : t('shareConnect.privacyRadiusOff')
                }
                onChange={(event) => setRedactRadiusM(clampPrivacyRadiusM(Number(event.target.value)))}
              />

              <div className="share-slider-ticks">
                <button
                  type="button"
                  className="share-slider-tick"
                  onClick={() => setRedactRadiusM(0)}
                >
                  {t('shareConnect.privacyTickOff')}
                </button>
                <button
                  type="button"
                  className="share-slider-tick share-slider-tick-recommended"
                  style={{ '--recommended-tick-pos': `${recommendedTickPercent}%` } as CSSProperties}
                  onClick={() => setRedactRadiusM(RECOMMENDED_PRIVACY_RADIUS_M)}
                >
                  {t('shareConnect.privacyTickRecommended', { radius: RECOMMENDED_PRIVACY_RADIUS_M })}
                </button>
                <button
                  type="button"
                  className="share-slider-tick share-slider-tick-max"
                  onClick={() => setRedactRadiusM(MAX_PRIVACY_RADIUS_M)}
                >
                  {t('shareConnect.privacyTickMax', { radius: MAX_PRIVACY_RADIUS_M })}
                </button>
              </div>
              {allPointsRedacted ? (
                <Notice tone="warning">
                  {t('shareConnect.privacyAllRedacted', { radius: previewRadiusM })}
                </Notice>
              ) : null}
            </div>
          </div>

          <div className="share-export-column">
            <section className="share-card share-card-primary" aria-labelledby={`${baseId}-tracks-title`}>
              <div className="share-card-header">
                <h2 id={`${baseId}-tracks-title`} className="share-card-title">
                  {t('shareConnect.combinedTracksTitle')}
                </h2>
                <span className="share-card-ext share-card-ext-accent">.{trackFormat}</span>
              </div>
              <p className="share-card-desc">{t('shareConnect.combinedTracksDesc')}</p>

              <div
                className="share-format-grid"
                role="radiogroup"
                aria-label={t('shareConnect.formatGroupLabel')}
              >
                {formatCards.map(({ format, title, subtitle }) => {
                  const selected = trackFormat === format;
                  return (
                    <button
                      key={format}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`share-format-card${selected ? ' is-selected' : ''}`}
                      onClick={() => setTrackFormat(format)}
                    >
                      <span className="share-format-name">{title}</span>
                      <span className="share-format-subtitle">{subtitle}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                className="primary share-primary-btn"
                disabled={exportDisabled}
                title={exportBlockedReason}
                onClick={() => void runExport(trackFormat)}
              >
                {exportingFormat !== null &&
                (COMBINED_TRACK_FORMATS as readonly string[]).includes(exportingFormat)
                  ? t('archiveExportModal.exporting')
                  : t('shareConnect.exportCombinedButton', { ext: `.${trackFormat}` })}
              </button>
            </section>

            <section className="share-card share-card-secondary" aria-labelledby={`${baseId}-html-title`}>
              <div className="share-card-header">
                <h3 id={`${baseId}-html-title`} className="share-card-subtitle">
                  {t('shareConnect.standaloneMapTitle')}
                </h3>
                <span className="share-card-ext">.html</span>
              </div>

              <div className="share-html-options">
                <label className="share-checkbox-row">
                  <input
                    type="checkbox"
                    checked={offlineHtml}
                    onChange={(event) => setOfflineHtml(event.target.checked)}
                  />
                  <span>{t('shareConnect.offlineOnly')}</span>
                </label>

                <label
                  className={`share-checkbox-row${redacted ? ' is-disabled' : ''}`}
                  title={redacted ? t('shareConnect.cameraConesDisabledReason') : undefined}
                >
                  <input
                    type="checkbox"
                    disabled={redacted}
                    checked={includeGaze && !redacted}
                    aria-describedby={redacted ? gazeHelpId : undefined}
                    onChange={(event) => setIncludeGaze(event.target.checked)}
                  />
                  <span>{t('shareConnect.cameraViewCones')}</span>
                </label>
              </div>

              {redacted ? (
                <p id={gazeHelpId} className="share-html-hint">
                  {t('shareConnect.cameraConesDisabledReason')}
                </p>
              ) : null}

              <button
                type="button"
                className="share-secondary-btn"
                disabled={exportDisabled}
                title={exportBlockedReason}
                onClick={() => void runExport('html')}
              >
                {exportingFormat === 'html'
                  ? t('archiveExportModal.exporting')
                  : t('shareConnect.exportHtmlButton')}
              </button>
            </section>

            {exportError ? <ErrorNotice error={exportError} /> : null}

            {lastExportedPath ? (
              <div className="share-export-success" role="status">
                <div className="share-export-success-main">
                  <span className="share-export-success-icon" aria-hidden="true">
                    <Check size={14} />
                  </span>
                  <div className="share-export-success-copy">
                    <span className="share-export-success-title">{t('shareConnect.exportComplete')}</span>
                    <span className="share-export-success-path" title={lastExportedPath}>
                      {lastExportedPath}
                    </span>
                  </div>
                </div>
                <div className="share-export-success-actions">
                  <button
                    type="button"
                    className="share-reveal-btn"
                    onClick={() => void handleRevealExport()}
                  >
                    <FolderOpen size={13} aria-hidden="true" />
                    <span>{t('exportDone.revealInFolder')}</span>
                  </button>
                  <button
                    type="button"
                    className="share-dismiss-btn"
                    aria-label={t('notice.dismiss')}
                    title={t('notice.dismiss')}
                    onClick={() => setLastExportedPath(null)}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <ConnectAiAssistantsView />
      )}

      {replacePromptPath ? (
        <ConfirmReplaceDialog path={replacePromptPath} onAnswer={answerReplace} />
      ) : null}
    </section>
  );
}
