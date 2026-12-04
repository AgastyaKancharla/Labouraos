import { aadhaarReviewOf, comparisonOf, staffPartlyVerifiedOf } from './aadhaar-review';
import { fakePrisma } from './testing/fake-prisma';

const NOW = new Date('2026-12-04T06:00:00Z');

function seeded(latest: Record<string, unknown>, detail: Record<string, unknown> | null = { nameOnId: 'Ravi Kumar Rao', dateOfBirth: '1996-01-01', gender: 'M', area: 'Jayanagar', pincode: '560041' }) {
  const prisma = fakePrisma();
  prisma.identityVerification.rows.push({ id: 'iv-old', jobSeekerId: 'js-1', status: 'failed', vendor: 'team_lead_check', createdAt: new Date(NOW.getTime() - 60_000) });
  prisma.identityVerification.rows.push({ id: 'iv-1', jobSeekerId: 'js-1', createdAt: NOW, phoneLinked: 'linked', anotherIdRequestedAt: null, ...latest });
  if (detail) prisma.idCheckDetail.rows.push({ id: 'd-1', verificationId: 'iv-1', kind: 'aadhaar_qr', ...detail });
  return prisma;
}

describe('the partly verified Aadhaar of a job seeker, for staff screens', () => {
  it('only the latest check, and only a genuine Aadhaar waiting for the Team Lead', async () => {
    expect(await aadhaarReviewOf(seeded({ status: 'pending', vendor: 'uidai_secure_qr' }) as never, 'js-1')).toMatchObject({ verificationId: 'iv-1', aadhaar: { name: 'Ravi Kumar Rao' } });
    expect(await aadhaarReviewOf(seeded({ status: 'pending', vendor: 'team_lead_check' }) as never, 'js-1')).toBeNull();
    expect(await aadhaarReviewOf(seeded({ status: 'verified', vendor: 'uidai_secure_qr' }) as never, 'js-1')).toBeNull();
    // The details read from the QR already gone: nothing to show.
    expect(await aadhaarReviewOf(seeded({ status: 'pending', vendor: 'uidai_secure_qr' }, null) as never, 'js-1')).toBeNull();
  });

  it('the staff wording: status, reason with both names, hint, what to tell him', async () => {
    const out = await staffPartlyVerifiedOf(seeded({ status: 'pending', vendor: 'uidai_secure_qr', anotherIdRequestedAt: NOW }) as never, { id: 'js-1', name: 'R Rao' });
    expect(out).toMatchObject({
      status: 'Aadhaar partly verified · waiting for Team Lead',
      hint: 'Initials used instead of full name',
      nameKind: 'initials',
      anotherIdRequested: true,
    });
    expect(out!.reason).toContain('Ravi Kumar Rao');
    expect(out!.reason).toContain('R Rao');
    expect(out!.tellHim).toContain("we'll use the name on your Aadhaar");
  });

  it('the side by side shows only the last 4 of his mobile', async () => {
    const review = (await aadhaarReviewOf(seeded({ status: 'pending', vendor: 'uidai_secure_qr' }) as never, 'js-1'))!;
    const c = comparisonOf(review, { name: 'R Rao', dateOfBirth: new Date('1996-03-02T00:00:00Z'), gender: 'male', locality: 'Jayanagar', pincode: '560041', phone: '+919876512345' });
    expect(c.mobile).toEqual({ last4: '2345', linkedToAadhaar: 'linked' });
    expect(JSON.stringify(c)).not.toContain('9876512345');
    expect(c).toMatchObject({ decisionClass: 'C', summary: '2 of 4 details match · name looks like initials · date of birth differs', dateOfBirth: { parts: ['day', 'month'], firstOfJanuary: true } });
  });
});
