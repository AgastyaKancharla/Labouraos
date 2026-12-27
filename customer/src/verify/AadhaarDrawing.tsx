import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { C } from '@/v2/ui';

/** Where the small squares of the drawn code go. A made-up pattern: it holds no data and no scanner can read it. */
const DOTS: string = (() => {
  const n = 15;
  const corner = (x: number, y: number) => (x < 6 && y < 6) || (x >= n - 6 && y < 6) || (x < 6 && y >= n - 6);
  let d = '';
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      if (!corner(x, y) && (x * 7 + y * 11 + x * y * 5) % 9 < 4) d += `M${170 + x * 6} ${50 + y * 6}h6v6h-6z`;
    }
  }
  return d;
})();

const FINDERS: [number, number][] = [[170, 50], [230, 50], [170, 110]];

/** A plain drawing of a card with its big QR code marked. Not a copy of the real card: no emblem, no logo, no data. */
export function AadhaarDrawing() {
  return (
    <Svg width="100%" height={170} viewBox="0 0 300 180" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="qr-drawing">
      <Rect x={8} y={8} width={284} height={164} rx={14} fill={C.white} stroke={C.blueLine} strokeWidth={2} />
      <Rect x={24} y={42} width={46} height={58} rx={6} fill={C.blue100} />
      <Circle cx={47} cy={63} r={11} fill={C.blueLine} />
      <Path d="M29 100c2-14 9-20 18-20s16 6 18 20z" fill={C.blueLine} />
      <G fill={C.line}>
        <Rect x={80} y={46} width={62} height={8} rx={4} />
        <Rect x={80} y={64} width={48} height={8} rx={4} />
        <Rect x={80} y={82} width={56} height={8} rx={4} />
        <Rect x={24} y={132} width={118} height={12} rx={6} />
      </G>
      <Path d={DOTS} fill={C.navy} />
      {FINDERS.map(([x, y]) => (
        <G key={`${x}-${y}`}>
          <Rect x={x + 3} y={y + 3} width={24} height={24} fill="none" stroke={C.navy} strokeWidth={6} />
          <Rect x={x + 10} y={y + 10} width={10} height={10} fill={C.navy} />
        </G>
      ))}
      {/* the mark round the big code */}
      <Path d="M158 60V38h22M250 38h22v22M272 130v22h-22M180 152h-22v-22" fill="none" stroke={C.orange} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
