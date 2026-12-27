import { useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { OSM_TILES, TILE_HEADERS, tileUri } from '@/lib/mapTiles';
import { fonts } from '@/theme';
import { t2 } from '../i18n';
import { C, Icon, ic } from '../ui';

/**
 * A real map (owner, 27 Dec 2026: "real world map, how we should see in Google Maps"): streets and names, drag it, zoom it,
 * a pin and, for a distance, a circle over the areas it reaches. It is drawn from map pictures by the app itself, so there is
 * no map program inside the phone app that could close it (react-native-maps did that in an early test build). Where the
 * pictures come from is the server's word (GET /config `map`), so it can change without a new app. Without internet the
 * page still works: the map stays plain and the pin and the words around it are there.
 */
export interface MapPoint {
  latitude: number;
  longitude: number;
}

const TILE = 256;
const MIN_ZOOM = 4;
const MAX_ZOOM = 18;

/** Where a place is on the flat world of a zoom step, in points. */
export function toWorld(at: MapPoint, zoom: number): { x: number; y: number } {
  const size = TILE * 2 ** zoom;
  const sin = Math.sin((Math.max(-85, Math.min(85, at.latitude)) * Math.PI) / 180);
  return { x: ((at.longitude + 180) / 360) * size, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size };
}

export function fromWorld(x: number, y: number, zoom: number): MapPoint {
  const size = TILE * 2 ** zoom;
  const n = Math.PI - (2 * Math.PI * y) / size;
  return { latitude: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), longitude: (x / size) * 360 - 180 };
}

/** How many points a distance is on the screen, at this place and zoom. */
export function pointsFor(km: number, latitude: number, zoom: number): number {
  return (km * 1000) / ((156543.03392 * Math.cos((latitude * Math.PI) / 180)) / 2 ** zoom);
}

/** The closest zoom that still shows the whole circle. */
export function zoomFor(km: number, latitude: number, room: number): number {
  let zoom = MAX_ZOOM;
  while (zoom > MIN_ZOOM && pointsFor(km, latitude, zoom) * 2 > room * 0.94) zoom -= 1;
  return zoom;
}

interface RealMapProps {
  /** Where the pin is. */
  at: MapPoint;
  /** A circle around the pin. */
  km?: number | null;
  /** The pin stays in the middle and the map moves under it: the place in the middle is the answer. */
  onMove?: (at: MapPoint) => void;
  height?: number;
  /** What the map shows, for a screen reader. */
  label: string;
  testID?: string;
}

export function RealMap({ at, km = null, onMove, height = 220, label, testID }: RealMapProps) {
  const api = useCustomerApi();
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  const source = config.data?.map ?? OSM_TILES;
  const [width, setWidth] = useState(0);
  /** The person's own zoom; a new distance or place starts again at the zoom that fits. */
  const [own, setOwn] = useState<{ key: string; zoom: number; centre: MapPoint } | null>(null);
  const [drag, setDrag] = useState({ x: 0, y: 0 });

  // While the pin is being put on the shop the view follows the finger; `at` is then our own answer coming back.
  const key = onMove ? 'pin' : `${at.latitude},${at.longitude},${km}`;
  const fits = km ? zoomFor(km, at.latitude, Math.min(width || 320, height)) : 15;
  const mine = own?.key === key ? own : null;
  const zoom = mine?.zoom ?? fits;
  const centre = onMove ? at : (mine?.centre ?? at);

  const middle = toWorld(centre, zoom);
  const left = middle.x - drag.x - width / 2;
  const top = middle.y - drag.y - height / 2;

  /** Where the finger went down. */
  const from = useRef({ x: 0, y: 0 });
  const moved = (e: GestureResponderEvent) => ({ x: e.nativeEvent.pageX - from.current.x, y: e.nativeEvent.pageY - from.current.y });
  const drop = (e: GestureResponderEvent) => {
    const by = moved(e);
    setDrag({ x: 0, y: 0 });
    // A tap is not a move.
    if (Math.abs(by.x) + Math.abs(by.y) < 4) return;
    const to = fromWorld(middle.x - by.x, middle.y - by.y, zoom);
    if (onMove) onMove(to);
    else setOwn({ key, zoom, centre: to });
  };

  const zoomBy = (by: number) => setOwn({ key, zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom + by)), centre });

  const tiles: { key: string; uri: string; left: number; top: number }[] = [];
  if (width > 0) {
    const count = 2 ** zoom;
    for (let ty = Math.floor(top / TILE); ty * TILE < top + height; ty += 1) {
      if (ty < 0 || ty >= count) continue;
      for (let tx = Math.floor(left / TILE); tx * TILE < left + width; tx += 1) {
        const x = ((tx % count) + count) % count;
        tiles.push({
          key: `${zoom}/${tx}/${ty}`,
          uri: tileUri(source.tiles, zoom, x, ty),
          left: Math.round(tx * TILE - left),
          top: Math.round(ty * TILE - top),
        });
      }
    }
  }
  // In pin mode the pin never leaves the middle; otherwise it stays on its place while the map moves.
  const spot = toWorld(at, zoom);
  const pin = onMove ? { x: width / 2, y: height / 2 } : { x: spot.x - left, y: spot.y - top };
  const r = km ? pointsFor(km, at.latitude, zoom) : 0;

  return (
    <View style={[styles.map, { height }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} testID={testID}>
      <View
        style={StyleSheet.absoluteFill}
        onStartShouldSetResponder={() => true}
        // The page behind must not take the finger away in the middle of a move.
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          from.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        }}
        onResponderMove={(e) => setDrag(moved(e))}
        onResponderRelease={drop}
        onResponderTerminate={() => setDrag({ x: 0, y: 0 })}
        accessible accessibilityRole="image" accessibilityLabel={label} testID={testID ? `${testID}-face` : undefined}>
        {tiles.map((tile) => (
          <Image key={tile.key} source={{ uri: tile.uri, headers: TILE_HEADERS }} style={[styles.tile, { left: tile.left, top: tile.top }]} fadeDuration={0} accessibilityIgnoresInvertColors />
        ))}
        {r > 0 && width > 0 ? <View pointerEvents="none" style={[styles.circle, { left: pin.x - r, top: pin.y - r, width: r * 2, height: r * 2, borderRadius: r }]} /> : null}
        {width > 0 ? (
          <View pointerEvents="none" style={[styles.pin, { left: pin.x - 20, top: pin.y - 38 }]}>
            <Icon d="M12 22s7-7.200 7-12.500A7 7 0 0 0 5 9.500C5 14.800 12 22 12 22z" size={40} color={C.navy} fill />
            <View style={styles.pinDot} />
          </View>
        ) : null}
      </View>
      <View style={styles.zoom}>
        <Pressable onPress={() => zoomBy(1)} disabled={zoom >= MAX_ZOOM} accessibilityRole="button" accessibilityLabel={t2('Show closer')} style={styles.zoomBtn} testID={testID ? `${testID}-in` : undefined}>
          <Icon d={ic.plus} size={20} color={C.navy} sw={2.4} />
        </Pressable>
        <View style={styles.zoomLine} />
        <Pressable onPress={() => zoomBy(-1)} disabled={zoom <= MIN_ZOOM} accessibilityRole="button" accessibilityLabel={t2('Show more around')} style={styles.zoomBtn} testID={testID ? `${testID}-out` : undefined}>
          <Icon d="M5 12h14" size={20} color={C.navy} sw={2.4} />
        </Pressable>
      </View>
      {config.data?.map?.google === true ? (
        // Google asks that its name stands on its map as it is, in every language.
        <View pointerEvents="none" style={styles.google}>
          <Text style={styles.googleText}>Google Maps</Text>
        </View>
      ) : null}
      <View pointerEvents="none" style={styles.credit}>
        <Text style={styles.creditText}>{source.credit}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  map: { borderRadius: 5, overflow: 'hidden', backgroundColor: C.soft, borderWidth: 2, borderColor: C.navy, alignSelf: 'stretch' },
  tile: { position: 'absolute', width: TILE, height: TILE },
  circle: { position: 'absolute', backgroundColor: 'rgba(3,92,196,0.14)', borderWidth: 2, borderColor: C.blue },
  pin: { position: 'absolute', width: 40, height: 40 },
  pinDot: { position: 'absolute', left: 15.5, top: 11.5, width: 9, height: 9, borderRadius: 5, backgroundColor: C.white },
  zoom: { position: 'absolute', right: 8, top: 8, borderRadius: 4, backgroundColor: C.white, borderWidth: 2, borderColor: C.navy, overflow: 'hidden' },
  zoomBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  zoomLine: { height: 2, backgroundColor: C.navy },
  google: { position: 'absolute', left: 8, bottom: 4 },
  googleText: { fontFamily: fonts.body700, fontSize: 14, color: C.grey, backgroundColor: C.white, paddingHorizontal: 4 },
  credit: { position: 'absolute', right: 0, bottom: 0, backgroundColor: C.white, paddingHorizontal: 6, paddingVertical: 2 },
  // The map makers' own line: as small as map credits are, it is not for reading the app.
  creditText: { fontFamily: fonts.body600, fontSize: 10, color: C.grey },
});
