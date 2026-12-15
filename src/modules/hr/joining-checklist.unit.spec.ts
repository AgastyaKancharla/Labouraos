import { CHECKLIST_ROLES, DOCUMENT_KINDS, checklistFor, stateOf } from './joining-checklist';
import { decryptHrValue, encryptHrValue, last4 } from './hr-pii';

const required = (role: string) => checklistFor(role).filter((i) => i.required).map((i) => i.key);
const keys = (role: string) => checklistFor(role).map((i) => i.key);

describe('the joining file per role (HR plan section 3)', () => {
  it('asks a call agent for the identity papers, agreements and the recording policy, and nothing for a bike', () => {
    expect(required('call_agent')).toEqual(
      expect.arrayContaining(['passport_photo', 'pan_card', 'id_proof', 'address_proof', 'bank_proof', 'emergency_contact', 'date_of_birth', 'offer_letter', 'appointment_letter', 'nda', 'recording_policy', 'bgv_consent']),
    );
    expect(keys('call_agent')).not.toContain('driving_licence');
    expect(keys('call_agent')).not.toContain('vehicle_rc_insurance');
    expect(keys('call_agent')).not.toContain('field_safety');
    expect(keys('call_agent')).not.toContain('money_handling');
  });

  it('asks a field agent for the licence (with an expiry), field safety, and the recording policy only if it applies', () => {
    expect(required('field_agent')).toEqual(expect.arrayContaining(['driving_licence', 'field_safety']));
    expect(checklistFor('field_agent').find((i) => i.key === 'driving_licence')?.hasExpiry).toBe(true);
    expect(checklistFor('field_agent').find((i) => i.key === 'recording_policy')?.required).toBe(false);
    expect(checklistFor('field_agent').find((i) => i.key === 'vehicle_rc_insurance')?.required).toBe(false);
  });

  it('asks a team lead for education and past jobs, and the licence only if it applies', () => {
    expect(required('team_lead')).toEqual(expect.arrayContaining(['education_certificate', 'relieving_letter', 'experience_letter', 'reference_check']));
    expect(checklistFor('team_lead').find((i) => i.key === 'driving_licence')?.required).toBe(false);
  });

  it('asks Finance for money handling and no call recording policy; hr follows the Finance column', () => {
    expect(required('finance')).toContain('money_handling');
    expect(keys('finance')).not.toContain('recording_policy');
    expect(keys('hr')).toEqual(keys('finance'));
    expect(checklistFor('manager').find((i) => i.key === 'money_handling')?.required).toBe(false);
  });

  it('has no joining file for the CEO or an unknown role', () => {
    expect(checklistFor('ceo')).toEqual([]);
    expect(checklistFor('customer')).toEqual([]);
    expect(CHECKLIST_ROLES).not.toContain('ceo');
  });

  it('never lists an Aadhaar paper, a medical paper or any of the things the plan says never to collect (3.5)', () => {
    const everything = CHECKLIST_ROLES.flatMap((r) => checklistFor(r));
    const text = everything.map((i) => `${i.key} ${i.label}`.toLowerCase()).join('\n');
    for (const banned of ['medical', 'health', 'religion', 'caste', 'marital', 'blood', 'family income', 'password', 'pin ', 'otp']) {
      expect(text).not.toContain(banned);
    }
    // The only mention of Aadhaar is "other than Aadhaar" on the ID proof.
    expect(DOCUMENT_KINDS.filter((k) => /aadhaar|aadhar|uid/i.test(k))).toEqual([]);
    // ...and "Aadhaar masked" on PF Form 11 (15 Dec 2026): the number must be covered before scanning, never collected.
    expect([...new Set(everything.filter((i) => /aadhaar/i.test(i.label)).map((i) => i.key))].sort()).toEqual(['id_proof', 'pf_form_11']);
  });

  it('asks every role for the PF papers and offers ESI, gratuity and Form 16 only as "if it applies" (statutory group)', () => {
    for (const role of CHECKLIST_ROLES) {
      const byKey = new Map(checklistFor(role).map((i) => [i.key, i]));
      for (const key of ['pf_form_11', 'pf_form_2']) expect(byKey.get(key)).toMatchObject({ group: 'statutory', source: 'document', required: true });
      for (const key of ['esi_declaration', 'gratuity_form_f', 'previous_form_16']) expect(byKey.get(key)).toMatchObject({ group: 'statutory', source: 'document', required: false });
      expect(byKey.get('pf_form_11')?.label).toBe('PF Form 11 (Aadhaar masked)');
      expect(byKey.get('pf_form_11')?.hint).toBe('Cover the Aadhaar number before scanning');
      expect(byKey.get('pf_form_2')?.hint).toBe('Cover the Aadhaar number before scanning');
      expect(byKey.get('esi_declaration')?.hint).toBeNull();
    }
    for (const kind of ['pf_form_11', 'pf_form_2', 'esi_declaration', 'gratuity_form_f', 'previous_form_16']) expect(DOCUMENT_KINDS).toContain(kind);
  });

  it('counts a received, verified or not-needed paper as done and a rejected one as not', () => {
    expect([stateOf('received'), stateOf('verified'), stateOf('not_needed'), stateOf('rejected'), stateOf(null)]).toEqual(['done', 'done', 'not_needed', 'rejected', 'missing']);
  });
});

describe('HR field encryption', () => {
  beforeAll(() => {
    process.env.CALL_ROUTING_KEY = process.env.CALL_ROUTING_KEY || 'unit_test_call_routing_key_32_characters_long';
  });

  it('round trips, is not the value, and differs each time', () => {
    const a = encryptHrValue('ABCDE1234F');
    const b = encryptHrValue('ABCDE1234F');
    expect(a).not.toContain('ABCDE');
    expect(a).not.toEqual(b);
    expect(decryptHrValue(a)).toBe('ABCDE1234F');
  });

  it('is its own key: the call routing code cannot open it', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { decryptCallRoutingPhone } = require('../staff/call-routing-key') as typeof import('../staff/call-routing-key');
    expect(() => decryptCallRoutingPhone(encryptHrValue('9876543210'))).toThrow();
  });

  it('keeps the last 4 for display', () => {
    expect(last4('ABCDE1234F')).toBe('234F');
    expect(last4('98765 43210')).toBe('3210');
  });
});
