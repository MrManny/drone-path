import fs from 'node:fs';
import path from 'node:path';

import { errorMessage } from 'drone-path-core/errors';
import { isRecord } from 'drone-path-core/validation';
import {
  CONFIG_FILE_NAME,
  DEFAULT_CONFIG,
  SETTINGS_KEYS,
  formatHud,
  parseSettingsPatch,
  settingsPatchOf,
} from 'drone-path-engine/config';
import type { SettingsPatch } from 'drone-path-engine/config';

import { codedDesktopError } from '#shared/errors.js';
import type { MapPresetDto } from '#shared/ipc.js';

const PRESET_INDEX_VERSION = 1;
const PRESET_INDEX_FILE = 'index.json';
const MAX_PRESET_NAME_LENGTH = 64;

interface PresetIndexEntry {
  id: string;
  name: string;
  file: string;
}

interface PresetIndexFile {
  version: number;
  presets: PresetIndexEntry[];
}

export const BUILTIN_MAP_PRESETS: readonly MapPresetDto[] = [
  {
    id: 'builtin:satellite-follow',
    name: 'Satellite Follow',
    builtIn: true,
    settings: settingsPatchOf({
      ...DEFAULT_CONFIG,
      style: 'satellite',
      view: 'follow',
      zoom: 0,
      zoomOut: 0,
      trailColor: null,
      hud: { heading: true, alt: true, speed: true },
      headingFormat: 'arrow',
      hudScale: 1,
      hudPosition: 'top-left',
    }),
  },
  {
    id: 'builtin:mountain-topo-hud',
    name: 'Mountain Topo HUD',
    builtIn: true,
    settings: settingsPatchOf({
      ...DEFAULT_CONFIG,
      style: 'topo',
      view: 'follow',
      zoom: 0,
      zoomOut: 0,
      trailColor: '#e87f54',
      hud: { heading: true, alt: true, speed: true },
      headingFormat: 'arrow',
      hudScale: 1,
      hudPosition: 'top-left',
    }),
  },
  {
    id: 'builtin:minimal-overview',
    name: 'Minimal Overview',
    builtIn: true,
    settings: settingsPatchOf({
      ...DEFAULT_CONFIG,
      style: 'satellite',
      view: 'overview',
      zoom: 0,
      zoomOut: 1,
      trailColor: null,
      hud: { heading: false, alt: false, speed: false },
      headingFormat: 'arrow',
      hudScale: 1,
      hudPosition: 'top-left',
    }),
  },
];

function fillMissingSettings(raw: unknown): unknown {
  if (!isRecord(raw) || Array.isArray(raw)) return raw;
  const filled: Record<string, unknown> = { ...raw };
  for (const key of SETTINGS_KEYS) {
    if (!(key in filled)) filled[key] = DEFAULT_CONFIG[key];
  }
  return filled;
}

function serializePresetConfig(settings: SettingsPatch): string {
  const out: Record<string, unknown> = {};
  for (const key of SETTINGS_KEYS) {
    out[key] = key === 'hud' ? formatHud(settings.hud) : settings[key];
  }
  return `${JSON.stringify(out, null, 2)}\n`;
}

function slugifyName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || 'preset';
}

function readIndex(dir: string, log: (msg: string) => void): PresetIndexEntry[] {
  const indexPath = path.join(dir, PRESET_INDEX_FILE);
  let text: string;
  try {
    text = fs.readFileSync(indexPath, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      log(`presets index unreadable: ${errorMessage(e)}`);
    }
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || parsed.version !== PRESET_INDEX_VERSION || !Array.isArray(parsed.presets)) {
      return [];
    }
    const entries: PresetIndexEntry[] = [];
    for (const item of parsed.presets) {
      if (
        isRecord(item) &&
        typeof item.id === 'string' &&
        item.id.startsWith('custom:') &&
        typeof item.name === 'string' &&
        item.name.trim().length > 0 &&
        typeof item.file === 'string' &&
        path.basename(item.file) === item.file &&
        item.file.endsWith(CONFIG_FILE_NAME)
      ) {
        entries.push({ id: item.id, name: item.name.trim(), file: item.file });
      }
    }
    return entries;
  } catch (e) {
    log(`presets index invalid: ${errorMessage(e)}`);
    return [];
  }
}

function writeIndex(dir: string, entries: readonly PresetIndexEntry[]): void {
  fs.mkdirSync(dir, { recursive: true });
  const payload: PresetIndexFile = {
    version: PRESET_INDEX_VERSION,
    presets: [...entries],
  };
  fs.writeFileSync(path.join(dir, PRESET_INDEX_FILE), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

function readCustomPreset(
  dir: string,
  entry: PresetIndexEntry,
  log: (msg: string) => void,
): MapPresetDto | null {
  const filePath = path.join(dir, entry.file);
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const settings = parseSettingsPatch(fillMissingSettings(raw), `preset ${entry.name}`);
    return { id: entry.id, name: entry.name, builtIn: false, settings };
  } catch (e) {
    log(`preset "${entry.name}" skipped: ${errorMessage(e)}`);
    return null;
  }
}

export interface MapPresetsStore {
  list(): MapPresetDto[];
  save(raw: unknown): { preset: MapPresetDto; presets: MapPresetDto[] };
  remove(id: unknown): MapPresetDto[];
}

export function createMapPresetsStore(
  presetsDir: string,
  log: (msg: string) => void = () => {},
): MapPresetsStore {
  function list(): MapPresetDto[] {
    const custom: MapPresetDto[] = [];
    for (const entry of readIndex(presetsDir, log)) {
      const preset = readCustomPreset(presetsDir, entry, log);
      if (preset) custom.push(preset);
    }
    return [...BUILTIN_MAP_PRESETS, ...custom];
  }

  function save(raw: unknown): { preset: MapPresetDto; presets: MapPresetDto[] } {
    if (!isRecord(raw)) {
      throw codedDesktopError('INVALID_REQUEST', 'invalid preset save request');
    }
    const rawName = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!rawName || rawName.length > MAX_PRESET_NAME_LENGTH) {
      throw codedDesktopError('INVALID_REQUEST', 'preset name must be between 1 and 64 characters');
    }
    if (BUILTIN_MAP_PRESETS.some((preset) => preset.name.toLowerCase() === rawName.toLowerCase())) {
      throw codedDesktopError('INVALID_REQUEST', 'preset name conflicts with a built-in preset');
    }
    const settings = parseSettingsPatch(fillMissingSettings(raw.settings), 'preset settings');
    const entries = readIndex(presetsDir, log);
    const existing = entries.find((entry) => entry.name.toLowerCase() === rawName.toLowerCase());
    let entry: PresetIndexEntry;
    if (existing) {
      entry = { ...existing, name: rawName };
    } else {
      const baseSlug = slugifyName(rawName);
      let candidateSlug = baseSlug;
      let suffix = 2;
      while (entries.some((item) => item.id === `custom:${candidateSlug}`)) {
        candidateSlug = `${baseSlug}-${suffix}`;
        suffix += 1;
      }
      entry = {
        id: `custom:${candidateSlug}`,
        name: rawName,
        file: `${candidateSlug}.${CONFIG_FILE_NAME.replace(/^\./, '')}`,
      };
    }

    fs.mkdirSync(presetsDir, { recursive: true });
    fs.writeFileSync(path.join(presetsDir, entry.file), serializePresetConfig(settings), 'utf8');
    const nextEntries = existing
      ? entries.map((item) => (item.id === entry.id ? entry : item))
      : [...entries, entry];
    writeIndex(presetsDir, nextEntries);
    const preset: MapPresetDto = { id: entry.id, name: entry.name, builtIn: false, settings };
    return { preset, presets: list() };
  }

  function remove(id: unknown): MapPresetDto[] {
    if (typeof id !== 'string' || !id.startsWith('custom:')) {
      throw codedDesktopError('INVALID_REQUEST', 'only custom presets can be deleted');
    }
    const entries = readIndex(presetsDir, log);
    const target = entries.find((entry) => entry.id === id);
    if (!target) return list();
    try {
      fs.rmSync(path.join(presetsDir, target.file), { force: true });
    } catch (e) {
      log(`preset delete warning: ${errorMessage(e)}`);
    }
    writeIndex(
      presetsDir,
      entries.filter((entry) => entry.id !== id),
    );
    return list();
  }

  return { list, save, remove };
}
