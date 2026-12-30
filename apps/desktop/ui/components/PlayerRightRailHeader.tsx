'use client';

import { useId } from 'react';
import { Columns2, PanelRightClose, PictureInPicture2 } from 'lucide-react';

import { useDropdownMenu } from '../hooks/useDropdownMenu.js';
import { useTranslation } from '../lib/i18n.js';
import type { ReviewMapMode } from '../lib/layout.js';
import { MenuRow } from './MenuRow.js';

export type PlayerRailTab = 'map' | 'shots' | 'studio';

export interface PlayerRightRailHeaderProps {
  activeTab: PlayerRailTab;
  showMapTab: boolean;
  isPhoto?: boolean;
  onSelectTab: (tab: PlayerRailTab) => void;
  hasMap: boolean;
  mapMode: ReviewMapMode;
  effectiveMapMode: ReviewMapMode;
  narrowWindow: boolean;
  onChangeMapMode?: (mode: ReviewMapMode) => void;
  onCollapseRail: () => void;
}

interface LayoutMenuOption {
  id: 'sidebar' | 'pip' | 'hide';
  label: string;
  icon: typeof Columns2;
  disabled: boolean;
  checked?: boolean;
  role: 'menuitemradio' | 'menuitem';
  action: () => void;
}

export function PlayerRightRailHeader({
  activeTab,
  showMapTab,
  isPhoto = false,
  onSelectTab,
  hasMap,
  mapMode,
  effectiveMapMode,
  narrowWindow,
  onChangeMapMode,
  onCollapseRail,
}: PlayerRightRailHeaderProps) {
  const t = useTranslation();
  const menuId = useId();

  const options: LayoutMenuOption[] =
    hasMap && onChangeMapMode
      ? [
          {
            id: 'sidebar',
            label: t('playerRail.sideBySide'),
            icon: Columns2,
            disabled: narrowWindow,
            checked: effectiveMapMode === 'sidebar',
            role: 'menuitemradio',
            action: () => onChangeMapMode('sidebar'),
          },
          {
            id: 'pip',
            label: t('playerRail.pip'),
            icon: PictureInPicture2,
            disabled: false,
            checked: effectiveMapMode === 'pip',
            role: 'menuitemradio',
            action: () => onChangeMapMode('pip'),
          },
          {
            id: 'hide',
            label: t('playerRail.hidePanel'),
            icon: PanelRightClose,
            disabled: false,
            checked: false,
            role: 'menuitemradio',
            action: onCollapseRail,
          },
        ]
      : [
          {
            id: 'hide',
            label: t('playerRail.hidePanel'),
            icon: PanelRightClose,
            disabled: false,
            role: 'menuitem',
            action: onCollapseRail,
          },
        ];

  const currentIndex = Math.max(
    0,
    options.findIndex((option) => option.checked && !option.disabled),
  );

  const {
    open,
    active,
    setActive,
    openAt,
    close,
    rootRef,
    triggerRef,
    rowRef,
    onTriggerKeyDown,
    onMenuKeyDown,
  } = useDropdownMenu({
    rowCount: options.length,
    onActivate: (index) => {
      const chosen = options[index];
      if (!chosen || chosen.disabled) return;
      chosen.action();
      close(true);
    },
  });

  const layoutLabel = t('playerRail.layoutMenu');
  const layoutTitle =
    narrowWindow && mapMode === 'sidebar'
      ? t('playerRail.sideBySideCollapsedHint')
      : layoutLabel;

  return (
    <div className="player-rail-header">
      <div className="player-rail-tabs" role="tablist" aria-label={t('playerRail.tabsLabel')}>
        {showMapTab ? (
          <button
            type="button"
            role="tab"
            className="player-rail-tab"
            aria-selected={activeTab === 'map'}
            onClick={() => onSelectTab('map')}
          >
            {t('playerRail.mapTab')}
          </button>
        ) : null}
        <button
          type="button"
          role="tab"
          className="player-rail-tab"
          aria-selected={activeTab === 'shots'}
          onClick={() => onSelectTab('shots')}
        >
          {isPhoto ? t('playerRail.infoTab') : t('playerRail.shotsTab')}
        </button>
        {!isPhoto ? (
          <button
            type="button"
            role="tab"
            className="player-rail-tab"
            aria-selected={activeTab === 'studio'}
            onClick={() => onSelectTab('studio')}
          >
            {t('playerRail.studioTab')}
          </button>
        ) : null}
      </div>

      <div className="player-rail-layout-menu" ref={rootRef}>
        <button
          type="button"
          ref={triggerRef}
          className={`player-rail-layout-btn${open ? ' is-open' : ''}`}
          aria-label={layoutLabel}
          title={layoutTitle}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={() => (open ? close(true) : openAt(currentIndex))}
          onKeyDown={(event) => onTriggerKeyDown(event, currentIndex)}
        >
          <PictureInPicture2 size={15} aria-hidden="true" />
        </button>
        {open ? (
          <div
            id={menuId}
            className="menu-panel player-rail-layout-panel"
            role="menu"
            aria-label={layoutLabel}
            onKeyDown={onMenuKeyDown}
          >
            {options.map((option, index) => {
              const Icon = option.icon;
              return (
                <MenuRow
                  key={option.id}
                  role={option.role}
                  label={option.label}
                  icon={<Icon size={15} aria-hidden="true" />}
                  active={index === active}
                  disabled={option.disabled}
                  checked={option.checked}
                  onHover={() => setActive(index)}
                  onActivate={() => {
                    if (option.disabled) return;
                    option.action();
                    close(true);
                  }}
                  buttonRef={rowRef(index)}
                />
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}
