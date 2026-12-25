import { Linking } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { SupportContact } from '@/api/types';
import { isV2Connected } from '@/v2/connected';

const NONE: SupportContact = { phone: null, email: null };
/** Laboura's public number and email, as on its website: used by the connected build when the server gives none. */
export const PUBLIC_SUPPORT = { phone: '080 4831 8000', email: 'hello@laboura.com' } as const;

/**
 * Laboura's own phone number and email (GET /config `support`, 7 Dec 2026). Either can be null
 * (not set on the server, or an older server): the screens then hide that way of contact. The connected
 * build never leaves a person without one: it falls back to the public number and email.
 */
export function useSupport(): SupportContact {
  const api = useCustomerApi();
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  const support = config.data?.support ?? NONE;
  return isV2Connected() ? { phone: support.phone ?? PUBLIC_SUPPORT.phone, email: support.email ?? PUBLIC_SUPPORT.email } : support;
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
