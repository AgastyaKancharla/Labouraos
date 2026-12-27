import { View } from 'react-native';
import { colors } from '@/theme';

/** The Laboura colour stripe (`.sw`) under the header and above the tab bar. */
export function Swoosh({ height = 2 }: { height?: number }) {
  return <View style={{ height, backgroundColor: colors.navy }} />;
}
