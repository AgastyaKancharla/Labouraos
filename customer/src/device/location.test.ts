import * as Location from 'expo-location';
import { readPin } from './location';

jest.mock('expo-location', () => ({
  Accuracy: { High: 4 },
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getCurrentPositionAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  reverseGeocodeAsync: jest.fn(async () => [{ postalCode: '560 041', district: 'Jayanagar', city: 'Bengaluru' }]),
}));

const at = (latitude: number) => ({ coords: { latitude, longitude: 77.5838, accuracy: 12.4 } });
const now = Location.getCurrentPositionAsync as unknown as jest.Mock;
const before = Location.getLastKnownPositionAsync as unknown as jest.Mock;
const lookup = Location.reverseGeocodeAsync as unknown as jest.Mock;
const never = () => new Promise(() => undefined);

describe('readPin', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('gives the place and the pin code', async () => {
    now.mockResolvedValue(at(12.9308));
    await expect(readPin()).resolves.toEqual({ status: 'ok', pin: { latitude: 12.9308, longitude: 77.5838, accuracyM: 12 }, postalCode: '560041', areaName: 'Jayanagar' });
  });

  it('a phone that never finds its place: the person is told after 15 seconds, not left waiting', async () => {
    now.mockImplementation(never);
    before.mockResolvedValue(null);
    const answer = readPin();
    await jest.advanceTimersByTimeAsync(15_000);
    await expect(answer).resolves.toEqual({ status: 'error' });
  });

  it('or it uses where the phone was a moment ago', async () => {
    now.mockImplementation(never);
    before.mockResolvedValue(at(12.93));
    const answer = readPin();
    await jest.advanceTimersByTimeAsync(15_000);
    await expect(answer).resolves.toMatchObject({ status: 'ok', pin: { latitude: 12.93 } });
  });

  it('a pin code lookup that never answers does not hold the place back', async () => {
    now.mockResolvedValue(at(12.9308));
    lookup.mockImplementationOnce(never);
    const answer = readPin();
    await jest.advanceTimersByTimeAsync(4_000);
    await expect(answer).resolves.toMatchObject({ status: 'ok', postalCode: null });
  });

  it('a no to the place is a no', async () => {
    (Location.requestForegroundPermissionsAsync as unknown as jest.Mock).mockResolvedValueOnce({ granted: false });
    await expect(readPin()).resolves.toEqual({ status: 'denied' });
  });
});
