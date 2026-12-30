export type PlayerRailTab = 'map' | 'shots' | 'studio';

export interface RailTabAvailability {
  /** The rail hosts the map: the session has a map shown side by side. */
  showMapTab: boolean;
  /** Photos have no Map Studio tab. */
  isPhoto: boolean;
}

/** Map a requested rail tab to one the rail can show, falling back to Shots. */
export function resolveRailTab(tab: PlayerRailTab, availability: RailTabAvailability): PlayerRailTab {
  if (tab === 'map' && !availability.showMapTab) return 'shots';
  if (tab === 'studio' && availability.isPhoto) return 'shots';
  return tab;
}
