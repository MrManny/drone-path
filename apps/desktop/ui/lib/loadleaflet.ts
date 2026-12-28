import type * as Leaflet from 'leaflet';

/** Lazily loads Leaflet's namespace so it stays out of the initial bundle. */
export async function loadLeaflet(): Promise<typeof Leaflet> {
  // Leaflet's UMD build puts the namespace on `default`, but its types declare only named exports.
  const { default: L } = (await import('leaflet')) as unknown as {
    default: typeof Leaflet;
  };
  return L;
}
