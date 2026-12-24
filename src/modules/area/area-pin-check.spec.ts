import { BENGALURU_AREAS } from '../screens-call-registration/bengaluru-areas';
import { checkAreaPin } from './area-pin-check';

describe('checkAreaPin', () => {
  it('flags a Tumkur area whose pin sits inside Bengaluru, and an area with no pin', () => {
    const tumkur = checkAreaPin({ pincode: '572101', latitude: 12.9716, longitude: 77.5946 });
    expect(tumkur.status).toBe('far_from_pincode');
    expect(checkAreaPin({ pincode: '572101', latitude: null, longitude: null })).toEqual({ status: 'no_pin' });
    expect(checkAreaPin({ pincode: '572101', latitude: 0, longitude: 0 })).toEqual({ status: 'no_pin' });
    expect(checkAreaPin({ pincode: null, latitude: 12.97, longitude: 77.59 })).toEqual({ status: 'ok' });
  });

  it('no starting-list area has its pin far from its own PIN code', () => {
    const bad = BENGALURU_AREAS.filter((a) => checkAreaPin(a).status === 'far_from_pincode').map((a) => a.name);
    expect(bad).toEqual([]);
  });
});
