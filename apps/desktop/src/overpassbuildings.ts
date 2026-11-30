import { createHash } from 'node:crypto';
import type { Bbox } from 'drone-path-core/geo';
import type { ReplayBuildingData, ReplayBuildingsResult } from '#shared/ipc.js';
import { isBuildingBounds } from '#shared/buildingbounds.js';
import { buildingCache, BUILDING_CACHE_TTL_MS, MAX_BUILDING_BYTES } from './buildingcache.js';
import { decodeBuildings, MAX_BUILDING_ELEMENTS } from './buildinggeometry.js';

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
const USER_AGENT = 'Drone Path (https://github.com/MrManny/drone-path)';
const ATTEMPT_MS = 12_000;
const DEADLINE_MS = 36_000;

function buildingSelection({ minLat, maxLat, minLon, maxLon }: Bbox): string {
  const boxes = maxLon <= 180 ? [[minLat, minLon, maxLat, maxLon]] : [
    [minLat, minLon, maxLat, 180], [minLat, -180, maxLat, maxLon - 360],
  ];
  const selectors = boxes.flatMap((box) => {
    const polygon = `(${box.join(',')})`;
    return ['building', 'building:part'].flatMap((tag) => [
      `way["${tag}"]["${tag}"!="no"]${polygon};`,
      `relation["type"="multipolygon"]["${tag}"]["${tag}"!="no"]${polygon};`,
    ]);
  });
  return `[out:json][timeout:8][maxsize:33554432];(${selectors.join('')});`;
}

export function buildingQuery(bounds: Bbox): string {
  // Overpass must return full rings so buildings crossing the search boundary stay closed.
  return `${buildingSelection(bounds)}out geom qt ${MAX_BUILDING_ELEMENTS + 1};`;
}

async function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  const { promise, reject } = Promise.withResolvers<never>();
  const abort = () => reject(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  try {
    return await Promise.race([operation, promise]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

async function responseText(response: Response, signal: AbortSignal): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('building lookup returned no data');
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  try {
    if (!response.ok || Number(response.headers.get('content-length')) > MAX_BUILDING_BYTES) {
      throw new Error('building lookup response unavailable');
    }
    while (true) {
      const next = await abortable(reader.read(), signal);
      if (next.done) return text + decoder.decode();
      size += next.value.byteLength;
      if (size > MAX_BUILDING_BYTES) throw new Error('building lookup response too large');
      text += decoder.decode(next.value, { stream: true });
    }
  } finally {
    // A canceled body must not hold up dismissal of the overlay.
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function fetchBuildings(request: typeof fetch, query: string, signal: AbortSignal, attemptMs: number) {
  for (const endpoint of ENDPOINTS) {
    signal.throwIfAborted();
    const attempt = AbortSignal.any([signal, AbortSignal.timeout(attemptMs)]);
    try {
      const response = await abortable(request(endpoint, {
        method: 'POST', redirect: 'error', signal: attempt,
        headers: { 'User-Agent': USER_AGENT }, body: new URLSearchParams({ data: query }),
      }), attempt);
      const body = await responseText(response, attempt);
      const data = decodeBuildings(JSON.parse(body));
      attempt.throwIfAborted();
      return { body, data };
    } catch {
      signal.throwIfAborted();
    }
  }
  throw new Error('all building lookup providers failed');
}

export function createBuildingLookup(
  directory: string,
  request: typeof fetch = (...args) => fetch(...args),
  deadlineMs = DEADLINE_MS,
  attemptMs = ATTEMPT_MS,
) {
  const cache = buildingCache(directory);
  let active: { id: string; controller: AbortController } | null = null;
  let recent: { key: string; data: ReplayBuildingData; expires: number } | null = null;
  return {
    async load(id: string, bounds: Bbox): Promise<ReplayBuildingsResult> {
      if (typeof id !== 'string' || !id || id.length > 64 || !isBuildingBounds(bounds)) return { ok: false, reason: 'area' };
      if (active) return { ok: false, reason: 'unavailable' };
      const controller = new AbortController();
      active = { id, controller };
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(deadlineMs)]);
      // Preserve disk cache keys from before the server-side output order changed.
      const key = createHash('sha256').update(`${buildingSelection(bounds)}out geom ${MAX_BUILDING_ELEMENTS + 1};`).digest('hex');
      try {
        if (recent?.key === key && Date.now() < recent.expires) return { ok: true, data: recent.data };
        const cached = await abortable(cache.read(key), signal);
        if (cached !== null) {
          try { return { ok: true, data: decodeBuildings(JSON.parse(cached)) }; }
          catch { /* Read the current provider result if an on-disk entry is damaged. */ }
        }
        const { body, data } = await fetchBuildings(request, buildingQuery(bounds), signal, attemptMs);
        recent = { key, data, expires: Date.now() + BUILDING_CACHE_TTL_MS };
        void cache.write(key, body);
        return { ok: true, data };
      } catch {
        return { ok: false, reason: 'unavailable' };
      } finally {
        active = null;
      }
    },
    cancel(id: string): void {
      if (active?.id === id) active.controller.abort();
    },
  };
}
