import { Linking } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { SupportContact } from '@/api/types';

const NONE: SupportContact = { phone: null, email: null };

/**
 * Laboura's own phone number and email (GET /config `support`, 7 Dec 2026). Either can be null
 * (not set on the server, or an older server): the screens then hide that way of contact.
 */
export function useSupport(): SupportContact {
  const api = useCustomerApi();
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  return config.data?.support ?? NONE;
}

/** The dialler, with the number as the server wrote it (spaces dropped). */
export function callUrl(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

/** The mail app, with "<topic> · <code>" as the subject (English: the team reads English). */
export function emailUrl(email: string, subject: string): string {
  return `mailto:${email}?subject=${encodeURIComponent(subject)}`;
}

export function openUrl(url: string): void {
  void Linking.openURL(url).catch(() => undefined);
}
