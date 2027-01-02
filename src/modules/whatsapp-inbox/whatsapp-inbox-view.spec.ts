import { decodeCursor, displayNameOf, encodeCursor, errorTextOf, initialsOf, istDayStart, median, previewOf } from './whatsapp-inbox-view';

describe('WhatsApp inbox v2 helpers', () => {
  it('names a chat: record, then what the person told the bot, then the WhatsApp name, then the number', () => {
    const phone = '+919876543210';
    expect(displayNameOf({ recordName: 'Ravi Kumar', botName: 'Ravi K', profileName: 'rk', phone })).toBe('Ravi Kumar');
    expect(displayNameOf({ botName: 'Ravi K', profileName: 'rk', phone })).toBe('Ravi K');
    expect(displayNameOf({ profileName: 'rk', phone })).toBe('rk');
    expect(displayNameOf({ profileName: '  ', phone })).toBe('+91 98765 43210');
  });

  it('initials: one or two letters, "#" for a number', () => {
    expect(initialsOf('Ravi Kumar')).toBe('RK');
    expect(initialsOf('ravi')).toBe('R');
    expect(initialsOf('Anil Kumar Singh')).toBe('AK');
    expect(initialsOf('+91 98765 43210')).toBe('#');
    expect(initialsOf('')).toBe('#');
    expect(initialsOf('😀 Mohan')).toBe('M');
  });

  it('plain words for Meta error codes', () => {
    expect(errorTextOf('131047')).toBe('More than 24 hours since their last message');
    expect(errorTextOf('131026')).toBe('This number cannot get WhatsApp');
    expect(errorTextOf('130429')).toContain('WhatsApp has paused our sending');
    expect(errorTextOf('999')).toBe('WhatsApp did not deliver it');
    expect(errorTextOf(null)).toBe('WhatsApp did not deliver it');
  });

  it('previews: media rows from before v2 get the same label as new ones', () => {
    expect(previewOf('[image] my card', 'image')).toBe('📷 Photo my card');
    expect(previewOf('📷 Photo my card', 'image')).toBe('📷 Photo my card');
    expect(previewOf('[audio]', 'audio')).toBe('🎤 Voice message');
    expect(previewOf('hello', null)).toBe('hello');
    expect(previewOf('x'.repeat(300))).toHaveLength(120);
  });

  it('cursor round trip, and garbage is refused', () => {
    const at = new Date('2027-01-01T00:00:00.000Z');
    expect(decodeCursor(encodeCursor({ lastMessageAt: at, id: 'abc' }))).toEqual({ t: at, id: 'abc' });
    expect(decodeCursor(encodeCursor({ lastMessageAt: null, id: 'abc' }))).toEqual({ t: null, id: 'abc' });
    expect(decodeCursor('garbage')).toBeNull();
    expect(decodeCursor(Buffer.from('{"t":5,"id":"x"}').toString('base64url'))).toBeNull();
  });

  it('median and the IST day', () => {
    expect(median([])).toBeNull();
    expect(median([5])).toBe(5);
    expect(median([9, 1, 4])).toBe(4);
    expect(median([1, 2, 3, 10])).toBe(2.5);
    // 22:00 UTC on the 20th is 03:30 IST on the 21st.
    expect(istDayStart(new Date('2027-04-20T22:00:00Z')).toISOString()).toBe('2027-04-20T18:30:00.000Z');
    expect(istDayStart(new Date('2027-04-20T18:29:59Z')).toISOString()).toBe('2027-04-19T18:30:00.000Z');
  });
});
