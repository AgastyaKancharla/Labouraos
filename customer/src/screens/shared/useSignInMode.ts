import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';

/**
 * "pin" while WhatsApp codes wait for Meta (owner, 10 Dec 2026): the number and a
 * 4-digit PIN, no codes; "otp" otherwise. From GET /config, so the server switches
 * it without a new app. Unknown yet (loading) = null.
 */
export function useSignInMode(): 'otp' | 'pin' | null {
  const api = useCustomerApi();
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  if (!config.data) return config.isError ? 'otp' : null;
  return config.data.signInMode === 'pin' ? 'pin' : 'otp';
}
