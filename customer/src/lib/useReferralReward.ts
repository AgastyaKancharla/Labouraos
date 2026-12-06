import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { REFERRAL_REWARD_PAISE } from '@/api/live';
import { queryKeys } from '@/api/queryClient';

/**
 * What a referral partner earns per person who joins a job: the CEO's
 * setting from the server (form options), never a number written in the app.
 * Until it loads (or on an older server) the default ₹150.
 */
export function useReferralReward(): number {
  const api = useCustomerApi();
  const options = useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: 60 * 60_000 });
  return options.data?.referral?.rewardPaise ?? REFERRAL_REWARD_PAISE;
}
