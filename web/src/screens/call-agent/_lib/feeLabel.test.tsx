import { describe, expect, it } from 'vitest';
import type { SeekerProfile } from './api';
import { feeLabel } from './ProfileParts';

const t = ((key: string, v?: Record<string, unknown>) => (v ? `${key}:${JSON.stringify(v)}` : key)) as never;
const profile = (status: string, glance: Partial<SeekerProfile['glance']>) =>
  ({ status, glance: { paid: true, guaranteeDay: null, guaranteeDays: 30, ...glance } }) as unknown as SeekerProfile;

describe('feeLabel (30 Nov: placed worker)', () => {
  it('says placed, not "30 days start after the ID check"', () => {
    expect(feeLabel(profile('placed', {}), t)).toBe('ca.glance.paidPlaced');
  });
  it('keeps the ID-check line only for someone waiting for it', () => {
    expect(feeLabel(profile('paid_waiting_id', {}), t)).toBe('ca.glance.paidWaitingId');
  });
  it('shows the guarantee day while it runs, and not paid when unpaid', () => {
    expect(feeLabel(profile('active', { guaranteeDay: 3 }), t)).toBe('ca.glance.paidDay:{"day":3,"days":30}');
    expect(feeLabel(profile('lead', { paid: false }), t)).toBe('ca.glance.notPaid');
  });
});
