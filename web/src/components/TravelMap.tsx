import { project } from './PinMap';
import { coveredAreas, hasCentre, type AreaPoint, type TravelPoint } from './coverage';

/**
 * Home pin and each work place with its own travel circle, on the same free OpenStreetMap tiles as PinMap
 * (plain images, no map package, no key), and our areas as dots: blue when a circle reaches them.
 */
const TILE = 256;
const BOX = 300;

export type MapPlace = TravelPoint & { kind: 'home' | 'work'; name: string };

function view(places: readonly MapPlace[]) {
  const edges = places.flatMap((p) => {
    const dLat = p.km / 111;
    const dLng = p.km / (111 * Math.cos((p.latitude * Math.PI) / 180));
    return [[p.latitude + dLat, p.longitude + dLng], [p.latitude - dLat, p.longitude - dLng]];
  });
  const lats = edges.map((e) => e[0]);
  const lngs = edges.map((e) => e[1]);
  const lat = (Math.max(...lats) + Math.min(...lats)) / 2;
  const lng = (Math.max(...lngs) + Math.min(...lngs)) / 2;
  let zoom = 15;
  for (; zoom > 7; zoom -= 1) {
    const a = project(Math.max(...lats), Math.min(...lngs), zoom);
    const b = project(Math.min(...lats), Math.max(...lngs), zoom);
    if (b.x - a.x <= BOX && b.y - a.y <= BOX) break;
  }
  return { lat, lng, zoom };
}

export function TravelMap({ places, areas, anywhere, label }: { places: readonly MapPlace[]; areas: readonly AreaPoint[]; anywhere: boolean; label: string }) {
  if (places.length === 0) return null;
  const { lat, lng, zoom } = view(places);
  const c = project(lat, lng, zoom);
  const covered = new Set(coveredAreas(areas, places, anywhere).map((a) => a.name));
  const at = (latitude: number, longitude: number) => {
    const p = project(latitude, longitude, zoom);
    return { left: `calc(50% + ${Math.round(p.x - c.x)}px)`, top: `calc(50% + ${Math.round(p.y - c.y)}px)` };
  };
  const tiles: { x: number; y: number }[] = [];
  for (let dx = -2; dx <= 2; dx += 1) {
    for (let dy = -1; dy <= 1; dy += 1) tiles.push({ x: Math.floor(c.x / TILE) + dx, y: Math.floor(c.y / TILE) + dy });
  }
  return (
    <div className="reg-map" role="img" aria-label={label} data-testid="travel-map">
      {tiles.map((t) => (
        <img
          key={`${zoom}-${t.x}-${t.y}`}
          src={`https://tile.openstreetmap.org/${zoom}/${t.x}/${t.y}.png`}
          alt=""
          width={TILE}
          height={TILE}
          style={{ left: `calc(50% + ${Math.round(t.x * TILE - c.x)}px)`, top: `calc(50% + ${Math.round(t.y * TILE - c.y)}px)` }}
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ))}
      {places.map((p) => {
        const metresPerPixel = (156543.03392 * Math.cos((p.latitude * Math.PI) / 180)) / 2 ** zoom;
        const size = Math.round((2 * p.km * 1000) / metresPerPixel);
        return <span key={`ring-${p.kind}-${p.name}`} className={`reg-map__ring ${p.kind}`} data-testid={`ring-${p.kind}`} data-km={p.km} style={{ ...at(p.latitude, p.longitude), width: size, height: size }} />;
      })}
      {areas.filter(hasCentre).map((a) => (
        <span key={a.name} className={`reg-map__dot${covered.has(a.name) ? ' on' : ''}`} title={a.name} style={at(a.latitude, a.longitude)} />
      ))}
      {places.map((p) => (
        <span key={`pin-${p.kind}-${p.name}`} className={`reg-map__pin ${p.kind}`} style={at(p.latitude, p.longitude)}>
          {p.name}
        </span>
      ))}
      <span className="lb-pinmap__credit">© OpenStreetMap contributors</span>
    </div>
  );
}
