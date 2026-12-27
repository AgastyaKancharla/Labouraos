import { useQuery } from '@tanstack/react-query';
import { api } from '../../../../lib/api/client';
import type { Period } from '../../../../lib/period';

/** Every Home section's request starts with this key, so the page's Refresh button can ask them all again. */
export const HOME_QUERY_KEY = 'ceo-home';

export function useHomeQuery<T>(section: string, period: Period) {
  return useQuery({
    queryKey: [HOME_QUERY_KEY, section, period.from, period.to],
    queryFn: () => api.get<T>(`/ceo/home/${section}`, { query: { from: period.from, to: period.to } }),
  });
}
