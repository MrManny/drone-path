import type { Translate } from '../../shared/desktop-i18n/loader.js';
import { isValidRenderConfig, normalizeDimensions } from 'drone-path-engine/config';
import type {
  ConfigOverrides,
  HeadingFormat,
  HudLayout,
  HudPosition,
  RenderConfig,
  MapStyle,
  ViewMode,
} from 'drone-path-engine/config';

export function patchConfig(
  config: RenderConfig,
  patch: ConfigOverrides,
): RenderConfig | null {
  const next: RenderConfig = { ...config, ...patch, hud: patch.hud ?? config.hud };
  if (!isValidRenderConfig(next)) return null;
  return { ...next, ...normalizeDimensions(next.width, next.height) };
}

export function setHudChip(
  hud: HudLayout,
  chip: keyof HudLayout,
  on: boolean,
): HudLayout {
  const next = { ...hud };
  next[chip] = on;
  return next;
}

export function styleLabels(t: Translate): Record<MapStyle, string> {
  return {
    satellite: t('settings.satellite'),
    topo: t('settings.topographic'),
  };
}

export function viewLabels(t: Translate): Record<ViewMode, string> {
  return {
    follow: t('settings.follow'),
    overview: t('settings.overview'),
  };
}

export function headingFormatLabels(t: Translate): Record<HeadingFormat, string> {
  return {
    arrow: t('settings.headingArrow'),
    degrees: t('settings.headingDegrees'),
  };
}

export const HUD_SCALE_PRESETS = [
  { id: 'small', scale: 0.75 },
  { id: 'medium', scale: 1 },
  { id: 'large', scale: 1.35 },
] as const;

export type HudScalePresetId = (typeof HUD_SCALE_PRESETS)[number]['id'];

export function hudScalePresetLabels(t: Translate): Record<HudScalePresetId, string> {
  return {
    small: t('settings.hudScaleSmall'),
    medium: t('settings.hudScaleMedium'),
    large: t('settings.hudScaleLarge'),
  };
}

export function hudPositionLabels(t: Translate): Record<HudPosition, string> {
  return {
    'top-left': t('settings.hudPositionTopLeft'),
    'top-center': t('settings.hudPositionTopCenter'),
    'top-right': t('settings.hudPositionTopRight'),
    'bottom-left': t('settings.hudPositionBottomLeft'),
    'bottom-center': t('settings.hudPositionBottomCenter'),
    'bottom-right': t('settings.hudPositionBottomRight'),
  };
}
