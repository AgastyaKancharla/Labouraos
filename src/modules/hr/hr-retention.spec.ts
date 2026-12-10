import { DOCUMENT_KINDS } from './joining-checklist';
import {
  HR_ID_DOCUMENTS_KEPT_MONTHS_AFTER_LEAVING,
  HR_ID_DOCUMENT_KINDS,
  HR_RETENTION_DRY_RUN_ENV,
  HR_RETENTION_LAWYER_TO_CONFIRM,
  hrRetentionDryRun,
  idDocumentsCutoff,
  idDocumentsDue,
  monthsBefore,
} from './hr-retention';

describe('HR retention periods (plan 5.6, lawyer to confirm)', () => {
  it('is one constants file that says it still needs the lawyer: ID, address and police papers, 6 months after leaving', () => {
    expect(HR_RETENTION_LAWYER_TO_CONFIRM).toBe(true);
    expect(HR_ID_DOCUMENTS_KEPT_MONTHS_AFTER_LEAVING).toBe(6);
  });

  it('names only kinds that exist in the joining file, and never money or letters HR must keep', () => {
    for (const kind of HR_ID_DOCUMENT_KINDS) expect(DOCUMENT_KINDS).toContain(kind);
    for (const kept of ['bank_proof', 'offer_letter', 'appointment_letter', 'relieving_letter', 'experience_letter', 'education_certificate']) {
      expect(HR_ID_DOCUMENT_KINDS).not.toContain(kept);
    }
    expect([...HR_ID_DOCUMENT_KINDS].sort()).toEqual(['address_proof', 'driving_licence', 'id_proof', 'pan_card', 'police_verification']);
  });

  it('counts calendar months back and never lands in the wrong month', () => {
    expect(monthsBefore(new Date('2026-12-10T05:00:00Z'), 6).toISOString()).toBe('2026-06-10T05:00:00.000Z');
    expect(monthsBefore(new Date('2026-08-31T00:00:00Z'), 6).toISOString()).toBe('2026-02-28T00:00:00.000Z');
    expect(monthsBefore(new Date('2028-08-31T00:00:00Z'), 6).toISOString()).toBe('2028-02-29T00:00:00.000Z');
    expect(monthsBefore(new Date('2026-02-15T00:00:00Z'), 6).toISOString()).toBe('2025-08-15T00:00:00.000Z');
  });
});

describe('the rule on the pure function: ID, address and police papers are due 6 months after the person LEFT', () => {
  const now = new Date('2026-12-10T10:00:00Z');

  it('is due exactly at the cutoff and after, not one second before', () => {
    expect(idDocumentsCutoff(now).toISOString()).toBe('2026-06-10T10:00:00.000Z');
    expect(idDocumentsDue(new Date('2026-06-10T10:00:00Z'), now)).toBe(true);
    expect(idDocumentsDue(new Date('2026-06-10T10:00:01Z'), now)).toBe(false);
    expect(idDocumentsDue(new Date('2025-01-01T00:00:00Z'), now)).toBe(true);
  });

  it('is never due for someone who has not left (no deactivation date, or reactivated)', () => {
    expect(idDocumentsDue(null, now)).toBe(false);
    expect(idDocumentsDue(undefined, now)).toBe(false);
  });

  it('moves with the clock that is passed in (no hidden new Date)', () => {
    const left = new Date('2026-06-30T00:00:00Z');
    expect(idDocumentsDue(left, new Date('2026-12-29T23:59:59Z'))).toBe(false);
    expect(idDocumentsDue(left, new Date('2026-12-30T00:00:00Z'))).toBe(true);
  });
});

describe('dry run is the default until the lawyer confirms', () => {
  it('is on when the variable is missing, empty, 1, true or anything but 0', () => {
    expect(HR_RETENTION_DRY_RUN_ENV).toBe('HR_RETENTION_DRY_RUN');
    for (const value of [undefined, '', '1', 'true', 'yes', ' 1 ', '00', 'off']) {
      expect(hrRetentionDryRun({ HR_RETENTION_DRY_RUN: value })).toBe(true);
    }
    expect(hrRetentionDryRun({})).toBe(true);
  });

  it('is off only when the variable is 0', () => {
    expect(hrRetentionDryRun({ HR_RETENTION_DRY_RUN: '0' })).toBe(false);
    expect(hrRetentionDryRun({ HR_RETENTION_DRY_RUN: ' 0 ' })).toBe(false);
  });
});
