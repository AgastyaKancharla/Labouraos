import { View } from 'react-native';
import { RealMap, type MapPoint } from '@/v2/live/RealMap';
import { Tap, type Press } from './Tap';
import { Icon } from './marks';
import { Txt } from './Txt';
import { C } from '../theme';

export type { MapPoint } from '@/v2/live/RealMap';

interface MapProps extends Press {
  at: MapPoint;
  /** A circle around the place. */
  km?: number | null;
  /** The pin stays in the middle and the streets move under it: the answer is the place in the middle. */
  onMove?: (at: MapPoint) => void;
  height?: number;
  /** What it shows, in English. */
  label: string;
  /** A small button on the map ("Open the map"). With it the map itself cannot be moved. */
  button?: string;
  testID?: string;
}

/** A real map with streets (pictures from where the server says): see, drag, zoom. */
export function MapView({ at, km, onMove, height = 200, label, button, testID, ...press }: MapProps) {
  return (
    <View style={{ borderRadius: 22, overflow: 'hidden' }}>
      <View pointerEvents={button ? 'none' : 'auto'}>
        <RealMap at={at} km={km} onMove={onMove} height={height} label={label} testID={testID} />
      </View>
      {button ? (
        <Tap {...press} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: C.white, boxShadow: '0px 10px 20px -8px rgba(7,27,77,.55)' }}>
            <Icon n="pin" size={19} color={C.royal} />
            <Txt style={{ fontWeight: '800', color: C.royal }}>{button}</Txt>
          </View>
        </Tap>
      ) : null}
    </View>
  );
}
