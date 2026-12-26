import { fireEvent, screen } from '@testing-library/react-native';
import { fakeApi, renderWithApp } from '@/test/render';
import { V2Provider } from '../store';
import { RealMap, fromWorld, pointsFor, toWorld, zoomFor } from './RealMap';

const JP = { latitude: 12.89, longitude: 77.58 };
const touch = (pageX: number, pageY: number) => ({ nativeEvent: { pageX, pageY } });

describe('the real map', () => {
  it('knows where a place is and comes back to it', () => {
    const at = toWorld(JP, 15);
    const back = fromWorld(at.x, at.y, 15);
    expect(back.latitude).toBeCloseTo(JP.latitude, 6);
    expect(back.longitude).toBeCloseTo(JP.longitude, 6);
    // The tile a real map server has for this place at zoom 15.
    expect([Math.floor(at.x / 256), Math.floor(at.y / 256)]).toEqual([23445, 15200]);
  });

  it('the zoom always shows the whole circle, as close as it can', () => {
    for (const km of [1, 3, 5, 8, 10, 15, 20]) {
      const zoom = zoomFor(km, JP.latitude, 250);
      expect(pointsFor(km, JP.latitude, zoom) * 2).toBeLessThanOrEqual(250);
      expect(pointsFor(km, JP.latitude, zoom + 1) * 2).toBeGreaterThan(235);
    }
  });

  const show = async (onMove?: (at: { latitude: number; longitude: number }) => void) => {
    await renderWithApp(<V2Provider><RealMap at={JP} km={onMove ? null : 3} onMove={onMove} label="Map of JP Nagar" testID="map" /></V2Provider>, { api: fakeApi() });
    await fireEvent(screen.getByTestId('map'), 'layout', { nativeEvent: { layout: { width: 320, height: 220 } } });
  };

  it('shows the credit the map asks for, and the zoom buttons', async () => {
    await show();
    expect(screen.getByText('© OpenStreetMap contributors')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('map-in'));
    await fireEvent.press(screen.getByTestId('map-out'));
    expect(screen.getByLabelText('Map of JP Nagar')).toBeTruthy();
  });

  it('a shop: moving the map to the left puts the pin further east; a tap moves nothing', async () => {
    const onMove = jest.fn();
    await show(onMove);
    const face = screen.getByTestId('map-face');
    await fireEvent(face, 'responderGrant', touch(200, 100));
    await fireEvent(face, 'responderMove', touch(100, 100));
    await fireEvent(face, 'responderRelease', touch(100, 100));
    expect(onMove).toHaveBeenCalledTimes(1);
    const to = onMove.mock.calls[0]![0] as { latitude: number; longitude: number };
    expect(to.longitude).toBeGreaterThan(JP.longitude);
    expect(to.latitude).toBeCloseTo(JP.latitude, 5);
    await fireEvent(face, 'responderGrant', touch(200, 100));
    await fireEvent(face, 'responderRelease', touch(201, 100));
    expect(onMove).toHaveBeenCalledTimes(1);
  });
});
