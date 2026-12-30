import { useQuery } from '@tanstack/react-query';
import { api } from '../../../../lib/api/client';
import { LIVE_REFRESH } from '../../../../lib/liveRefresh';
import type { Period } from '../../../../lib/period';

/** Every Home section's request starts with this key, so the page's Refresh button can ask them all again. */
export const HOME_QUERY_KEY = 'ceo-home';

/** `live`: the section refreshes by itself (Agents and Staff day). */
export function useHomeQuery<T>(section: string, period: Period, live = false) {
  return useQuery({
    queryKey: [HOME_QUERY_KEY, section, period.from, period.to],
    queryFn: () => api.get<T>(`/ceo/home/${section}`, { query: { from: period.from, to: period.to } }),
    ...(live ? LIVE_REFRESH : {}),
  });
}
