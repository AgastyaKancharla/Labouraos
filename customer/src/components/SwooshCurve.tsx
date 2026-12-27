import { View } from 'react-native';

interface Props {
  /** Kept for the older callers. */
  fill?: string;
  height?: number;
  testID?: string;
}

/** Where a navy top meets the page. The app's look has straight lines, so nothing is drawn here any more. */
export function SwooshCurve({ testID }: Props) {
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID={testID} />;
}
