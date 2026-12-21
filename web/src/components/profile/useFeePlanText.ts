import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api/client';
import { useT } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/en';

/**
 * The fee plan of a business as words ("₹499, no replacement", "15% with the guarantee", "15% at selection"),
 * from GET /businesses/:id/first-hire (the same cached answer the First hire card reads). Null when the
 * business has none or the viewer may not read it. `enabled` false (a job seeker page) asks nothing.
 */
export function useFeePlanText(businessId: string | undefined): string | null {
  const t = useT();
  const q = useQuery({
    queryKey: ['first-hire', businessId ?? ''],
    queryFn: () => api.get<{ plan?: string }>(`/businesses/${encodeURIComponent(businessId!)}/first-hire`),
    enabled: Boolean(businessId),
    retry: false,
  });
  const plan = q.data?.plan;
  if (!plan) return null;
  return ['starter', 'guarantee', 'full_at_selection'].includes(plan) ? t(`profile.feePlan.${plan}` as MessageKey) : plan.replace(/_/g, ' ');
}
