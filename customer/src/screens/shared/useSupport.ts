import { Linking } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { SupportContact } from '@/api/types';

const NONE: SupportContact = { phone: null, email: null, whatsapp: null };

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

/**
 * Contact us (21 Dec 2026): a WhatsApp chat with Laboura's number, the first message already typed with his ID
 * (English: the team reads English). The chat lands in the office WhatsApp inbox like any other.
 */
export function whatsappUrl(number: string, code: string): string {
  const text = code ? `Hi Laboura, my ID is ${code}.` : 'Hi Laboura.';
  return `https://wa.me/${number.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}

/** "919876543210" → "+91 98765 43210", how people read a mobile number. */
export function shownWhatsapp(number: string): string {
  const d = number.replace(/\D/g, '');
  return d.length === 12 ? `+${d.slice(0, 2)} ${d.slice(2, 7)} ${d.slice(7)}` : number;
}

export function openUrl(url: string): void {
  void Linking.openURL(url).catch(() => undefined);
}
