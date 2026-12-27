import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Vibration } from 'react-native';
import { I18nProvider } from '@/i18n';
import { AadhaarScanner } from './AadhaarScanner';

const scan = (text: string) => (globalThis as unknown as { __scanQr: (value: string) => void }).__scanQr(text);
const camera = () => screen.getByTestId('qr-camera');
const pass = (seconds: number) => act(async () => void (await jest.advanceTimersByTimeAsync(seconds * 1000)));

async function start() {
  const onText = jest.fn();
  const onCancel = jest.fn();
  const onOtherId = jest.fn();
  const shown = await render(
    <I18nProvider>
      <AadhaarScanner onText={onText} onCancel={onCancel} onOtherId={onOtherId} />
    </I18nProvider>,
  );
  expect(screen.queryByTestId('qr-camera')).toBeNull();
  await fireEvent.press(screen.getByTestId('qr-start'));
  return { onText, onCancel, onOtherId, shown };
}

// The mock camera does not pass zoom through, so the props are read from the component that was rendered.
jest.mock('expo-camera', () => {
  const { View } = require('react-native');
  const permission = { granted: true, canAskAgain: true };
  return {
    useCameraPermissions: () => [permission, jest.fn()],
    CameraView: (props: { zoom?: number; enableTorch?: boolean; onBarcodeScanned?: (r: { data: string }) => void }) => {
      (globalThis as unknown as { __scanQr: (v: string) => void }).__scanQr = (data) => props.onBarcodeScanned?.({ data });
      return <View testID="qr-camera" {...{ zoom: props.zoom, torch: props.enableTorch }} />;
    },
  };
});

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('the words change with time, and at 20 seconds another ID and try again are offered', async () => {
  const { onOtherId } = await start();
  expect(screen.getByText('Looking for the QR code…')).toBeTruthy();
  await pass(4);
  expect(screen.getByText('Hold still. It can take 10 to 15 seconds.')).toBeTruthy();
  await pass(5);
  expect(screen.getByText('Move the phone a little back.')).toBeTruthy();
  await pass(6);
  expect(screen.getByText('Tilt the card so there is no shine.')).toBeTruthy();
  expect(screen.queryByTestId('qr-other')).toBeNull();
  await pass(5);
  await fireEvent.press(screen.getByTestId('qr-other'));
  expect(onOtherId).toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('qr-again'));
  expect(screen.getByText('Looking for the QR code…')).toBeTruthy();
  expect(screen.queryByTestId('qr-again')).toBeNull();
});

it('zooms by itself, and leaves the zoom alone for 6 seconds after a tap', async () => {
  await start();
  expect(camera().props.zoom).toBe(0.2);
  await pass(1.5);
  expect(camera().props.zoom).toBe(0.25);
  await pass(1.5);
  expect(camera().props.zoom).toBe(0.3);
  await fireEvent.press(screen.getByTestId('qr-zoom-in'));
  expect(camera().props.zoom).toBe(0.36);
  await pass(5.9);
  expect(camera().props.zoom).toBe(0.36);
  await pass(1);
  expect(camera().props.zoom).toBe(0.41);
  await fireEvent.press(screen.getByTestId('qr-light'));
  expect(camera().props.torch).toBe(true);
});

it('on reading: a buzz, the green tick, and the text once', async () => {
  const buzz = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
  const { onText } = await start();
  await act(async () => {
    scan('<qr>');
    scan('<qr>');
  });
  expect(screen.getByText('Got it')).toBeTruthy();
  expect(screen.getByTestId('qr-got')).toBeTruthy();
  const zoom = camera().props.zoom;
  await pass(10);
  await act(async () => scan('<qr>'));
  expect(camera().props.zoom).toBe(zoom);
  expect(onText.mock.calls).toEqual([['<qr>']]);
  expect(buzz).toHaveBeenCalledTimes(1);
});

it('closed before the tick has passed: nothing is handed over', async () => {
  const { onText, shown } = await start();
  await act(async () => scan('<qr>'));
  await shown.unmount();
  await pass(2);
  expect(onText).not.toHaveBeenCalled();
});
