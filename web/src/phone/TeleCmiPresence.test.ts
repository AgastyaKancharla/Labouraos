import { describe, expect, it } from 'vitest';
import { wantedTeleCmiStatus } from './TeleCmiPresence';

const phone = (state: unknown) => ({ state }) as never;

describe('TeleCMI status from the console (17 Dec 2026): company-number calls ring only agents TeleCMI holds as online', () => {
  it('phone ready and Active, or on a call: online; after-call work is break, so no new call rings while he saves the outcome', () => {
    expect(wantedTeleCmiStatus(phone({ kind: 'ready' }), 'available')).toBe('online');
    expect(wantedTeleCmiStatus(phone({ kind: 'live', muted: false, held: false }), 'on_call')).toBe('online');
    expect(wantedTeleCmiStatus(phone({ kind: 'ready' }), 'after_call_notes')).toBe('break');
  });
  it('a break, lunch, meeting or training: break', () => {
    expect(wantedTeleCmiStatus(phone({ kind: 'ready' }), 'short_break')).toBe('break');
    expect(wantedTeleCmiStatus(phone({ kind: 'ready' }), 'team_meeting')).toBe('break');
    expect(wantedTeleCmiStatus(phone({ kind: 'ready' }), 'start_of_day')).toBe('break');
  });
  it('no day or a phone problem: offline; connecting, off or another tab holding the phone: nothing is said', () => {
    expect(wantedTeleCmiStatus(phone({ kind: 'ready' }), null)).toBe('offline');
    expect(wantedTeleCmiStatus(phone({ kind: 'problem', reason: 'microphone' }), 'available')).toBe('offline');
    expect(wantedTeleCmiStatus(phone({ kind: 'problem', reason: 'othertab' }), 'available')).toBeNull();
    expect(wantedTeleCmiStatus(phone({ kind: 'connecting' }), 'available')).toBeNull();
    expect(wantedTeleCmiStatus(phone({ kind: 'off' }), 'available')).toBeNull();
    expect(wantedTeleCmiStatus(null, 'available')).toBeNull();
    expect(wantedTeleCmiStatus(phone({ kind: 'ready' }), undefined)).toBeNull();
  });
});
