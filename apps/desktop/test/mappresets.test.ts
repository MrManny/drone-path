import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_CONFIG, settingsPatchOf } from 'drone-path-engine/config';
import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';
import { BUILTIN_MAP_PRESETS, createMapPresetsStore } from '../src/mappresets.js';

afterEach(cleanupTmpDirs);

describe('createMapPresetsStore', () => {
  it('lists built-in presets when no custom presets exist', () => {
    const store = createMapPresetsStore(tmpDir());
    const listed = store.list();
    expect(listed.length).toBe(BUILTIN_MAP_PRESETS.length);
    expect(listed.every((p) => p.builtIn)).toBe(true);
  });

  it('saves, reloads, overwrites, and deletes custom .dronepath.json presets', () => {
    const dir = tmpDir();
    const store = createMapPresetsStore(dir);
    const customSettings = settingsPatchOf({
      ...DEFAULT_CONFIG,
      style: 'topo',
      view: 'overview',
      zoomOut: 2,
      trailColor: '#e87f54',
      headingFormat: 'degrees',
      hudScale: 1.35,
    });

    const saved = store.save({ name: 'Alpine Ridge', settings: customSettings });
    expect(saved.preset.builtIn).toBe(false);
    expect(saved.preset.name).toBe('Alpine Ridge');
    expect(saved.presets.some((p) => p.name === 'Alpine Ridge')).toBe(true);

    // Written as a valid .dronepath.json file on disk
    const files = fs.readdirSync(dir);
    expect(files.some((file) => file.endsWith('.dronepath.json'))).toBe(true);

    // Fresh store instance reads back the saved preset
    const reloaded = createMapPresetsStore(dir).list();
    const found = reloaded.find((p) => p.id === saved.preset.id);
    expect(found?.settings.style).toBe('topo');
    expect(found?.settings.view).toBe('overview');
    expect(found?.settings.zoomOut).toBe(2);
    expect(found?.settings.headingFormat).toBe('degrees');
    expect(found?.settings.hudScale).toBe(1.35);

    // Overwriting by name updates in place without duplicating
    const updated = store.save({
      name: 'alpine ridge',
      settings: { ...customSettings, style: 'satellite' },
    });
    expect(updated.preset.id).toBe(saved.preset.id);
    expect(updated.preset.settings.style).toBe('satellite');
    expect(updated.presets.filter((p) => !p.builtIn)).toHaveLength(1);

    // Deleting removes the custom preset and its file
    const afterDelete = store.remove(saved.preset.id);
    expect(afterDelete.every((p) => p.builtIn)).toBe(true);
    expect(fs.readdirSync(dir).some((file) => file.endsWith('.dronepath.json'))).toBe(false);
  });

  it('rejects empty names, built-in name collisions, and deleting built-ins', () => {
    const store = createMapPresetsStore(tmpDir());
    const patch = settingsPatchOf(DEFAULT_CONFIG);

    expect(() => store.save({ name: '   ', settings: patch })).toThrow(/preset name/);
    expect(() =>
      store.save({ name: BUILTIN_MAP_PRESETS[0].name, settings: patch }),
    ).toThrow(/conflicts/);
    expect(() => store.remove(BUILTIN_MAP_PRESETS[0].id)).toThrow(/custom presets/);
  });

  it('skips corrupted preset files without breaking built-in presets', () => {
    const dir = tmpDir();
    const store = createMapPresetsStore(dir);
    const saved = store.save({ name: 'Broken One', settings: settingsPatchOf(DEFAULT_CONFIG) });
    const file = fs.readdirSync(dir).find((f) => f.endsWith('.dronepath.json'))!;
    fs.writeFileSync(path.join(dir, file), '{not valid json', 'utf8');

    const listed = store.list();
    expect(listed.length).toBe(BUILTIN_MAP_PRESETS.length);
    expect(listed.some((p) => p.id === saved.preset.id)).toBe(false);
  });

  it('backfills legacy custom preset files missing hudScale to 1', () => {
    const dir = tmpDir();
    const store = createMapPresetsStore(dir);
    const saved = store.save({ name: 'Legacy Look', settings: settingsPatchOf(DEFAULT_CONFIG) });
    const file = fs.readdirSync(dir).find((f) => f.endsWith('.dronepath.json'))!;
    const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as Record<string, unknown>;
    delete raw.hudScale;
    fs.writeFileSync(path.join(dir, file), JSON.stringify(raw, null, 2), 'utf8');

    const reloaded = createMapPresetsStore(dir).list();
    const found = reloaded.find((p) => p.id === saved.preset.id);
    expect(found?.settings.hudScale).toBe(1);
  });

  it('backfills legacy custom preset files missing hudPosition to top-left', () => {
    const dir = tmpDir();
    const store = createMapPresetsStore(dir);
    const saved = store.save({
      name: 'Legacy Position',
      settings: settingsPatchOf({ ...DEFAULT_CONFIG, hudPosition: 'bottom-right' }),
    });
    const file = fs.readdirSync(dir).find((f) => f.endsWith('.dronepath.json'))!;
    const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as Record<string, unknown>;
    delete raw.hudPosition;
    fs.writeFileSync(path.join(dir, file), JSON.stringify(raw, null, 2), 'utf8');

    const reloaded = createMapPresetsStore(dir).list();
    const found = reloaded.find((p) => p.id === saved.preset.id);
    expect(found?.settings.hudPosition).toBe('top-left');
  });
});
