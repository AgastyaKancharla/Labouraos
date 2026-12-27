/** Where the map pictures come from when the server does not say (GET /config `map`): OpenStreetMap, whose name must stand on the map. */
export const OSM_TILES = { tiles: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', credit: '© OpenStreetMap contributors' };

/** The map's owners ask every app to say who it is. */
export const TILE_HEADERS = { 'User-Agent': 'LabouraApp/1 (hello@laboura.com)' };

export function tileUri(tiles: string, zoom: number, x: number, y: number): string {
  return tiles.replace('{z}', String(zoom)).replace('{x}', String(x)).replace('{y}', String(y));
}
