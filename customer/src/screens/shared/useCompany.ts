import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { CompanyDetails } from '@/api/types';

/** Used until the server answers, or when an older server sends no company details. */
export const DEFAULT_COMPANY: CompanyDetails = {
  legalName: 'Laboura Private Limited',
  cin: null,
  registeredOffice: null,
  gstin: null,
  grievanceOfficer: { name: null, phone: null, email: null },
};

/**
 * The registered company and its Grievance Officer (GET /config `company`, 10 Dec 2026). Every
 * field but the name can be null: the screens then hide that line.
 */
export function useCompany(): CompanyDetails {
  const api = useCustomerApi();
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  return config.data?.company ?? DEFAULT_COMPANY;
}

/** "CIN U78…" / "GSTIN …" lines for a receipt or the About block, empty ones left out. */
export function companyLines(c: CompanyDetails, labels: { cin: string; gstin: string }): string[] {
  return [c.cin ? `${labels.cin} ${c.cin}` : null, c.registeredOffice, c.gstin ? `${labels.gstin} ${c.gstin}` : null].filter((x): x is string => !!x);
}
