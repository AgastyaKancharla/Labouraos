import { legalCompanyFrom, publicCompanyDetails } from './legal-document.service';
import { CustomerAuthController } from '../customer-account/customer-auth.controller';

const KEYS = ['COMPANY_LEGAL_NAME', 'COMPANY_CIN', 'COMPANY_ADDRESS', 'COMPANY_GSTIN', 'GRIEVANCE_OFFICER_NAME', 'GRIEVANCE_OFFICER_PHONE', 'GRIEVANCE_OFFICER_EMAIL'] as const;

/** Company details (10 Dec 2026): Settings first, then the server settings; blank means not set. */
describe('company details', () => {
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const k of KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  const empty = { companyLegalName: 'Laboura Private Limited', companyGstin: null, companyAddress: null };

  it('falls back to the server settings when Settings are empty or at their default', () => {
    process.env.COMPANY_LEGAL_NAME = 'LABOURA PRIVATE LIMITED';
    process.env.COMPANY_CIN = 'U78100KA2026PTC232414';
    process.env.GRIEVANCE_OFFICER_NAME = 'Grievance Officer';
    process.env.GRIEVANCE_OFFICER_EMAIL = 'grievance@laboura.com';
    expect(publicCompanyDetails(empty)).toEqual({
      legalName: 'LABOURA PRIVATE LIMITED',
      cin: 'U78100KA2026PTC232414',
      registeredOffice: null,
      gstin: null,
      grievanceOfficer: { name: 'Grievance Officer', phone: null, email: 'grievance@laboura.com' },
    });
  });

  it('lets the CEO Settings win over the server settings', () => {
    process.env.COMPANY_CIN = 'U00000KA2026PTC000000';
    const c = legalCompanyFrom({ ...empty, companyLegalName: 'Laboura Pvt Ltd', companyCin: 'U78100KA2026PTC232414', companyAddress: ' ' } as never);
    expect(c.legalName).toBe('Laboura Pvt Ltd');
    expect(c.cin).toBe('U78100KA2026PTC232414');
    expect(c.registeredOffice).toBeNull();
  });

  it('is null everywhere (name aside) when nothing is set', () => {
    expect(publicCompanyDetails(null)).toEqual({
      legalName: 'Laboura Private Limited',
      cin: null,
      registeredOffice: null,
      gstin: null,
      grievanceOfficer: { name: null, phone: null, email: null },
    });
  });

  it('is on the public config answer, read from the current Settings', async () => {
    process.env.COMPANY_CIN = 'U78100KA2026PTC232414';
    const pricing = { current: jest.fn().mockResolvedValue({ ...empty, grievanceOfficerEmail: 'g@laboura.com' }) };
    const config = await new CustomerAuthController({} as never, {} as never, pricing as never).config();
    expect(config.company).toMatchObject({ cin: 'U78100KA2026PTC232414', grievanceOfficer: { email: 'g@laboura.com' } });
  });

  it('still answers when Settings cannot be read', async () => {
    const pricing = { current: jest.fn().mockRejectedValue(new Error('down')) };
    const config = await new CustomerAuthController({} as never, {} as never, pricing as never).config();
    expect(config.company.legalName).toBe('Laboura Private Limited');
  });
});
