import { fireEvent, screen } from '@testing-library/react-native';

/** Scrolls the window of the full legal text to its last line, as a person does. */
export async function readToEnd(testID: string): Promise<void> {
  await fireEvent.scroll(await screen.findByTestId(testID), {
    nativeEvent: { contentOffset: { x: 0, y: 1600 }, layoutMeasurement: { width: 320, height: 400 }, contentSize: { width: 320, height: 2000 } },
  });
}
