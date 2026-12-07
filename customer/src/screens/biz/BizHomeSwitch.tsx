import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { BusinessHome } from '@/api/types';
import { BizHome } from './BizHome';
import { BizStart, businessStillStarting } from './BizStart';

/** Redesign (7 Dec 2026): the business Home is "getting started" until hiring can begin, then the pipeline Home. */
export function BizHomeSwitch(props: { profileId: string; home: BusinessHome; onRefresh: () => void; refreshing: boolean; notice?: ReactNode }) {
  const api = useCustomerApi();
  const fh = useQuery({ queryKey: queryKeys.firstHire(props.profileId), queryFn: () => api.firstHire(props.profileId), retry: false, staleTime: 60_000 });
  // While the first-hire status loads (or fails), decide on Home alone.
  return businessStillStarting(props.home, fh.data) ? <BizStart {...props} /> : <BizHome {...props} />;
}
