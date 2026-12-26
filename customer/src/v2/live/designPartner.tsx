import { StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { DetailsLockReason, DetailsValue, ReferralHome } from '@/api/types';
import { rupees } from '@/lib/money';
import { asTyped, t2 } from '../i18n';
import { C, IdCard, Icon, Tile, tileFg, type Tone } from '../ui';
import { BUSINESS_KIND_WORDS } from './businessKinds';
import { checksDone } from './partnerParts';

/**
 * Drawing pieces of the approved design for the partner screens, Help and Alerts. Like every part under live/, they show
 * only what the person typed or what Laboura's server answered; a piece with no value behind it is not drawn.
 */

// ------------------------------------------------------------------ office hours

/** The company's own hours (the server's `common/office-hours.ts`, owner 16 Dec 2026); a test keeps the two the same. */
export const OFFICE_HOURS = 'Mon–Sat, 9 AM–7 PM';
const OPEN_MINUTE = 9 * 60;
const CLOSE_MINUTE = 19 * 60;
const IST_MS = (5 * 60 + 30) * 60_000;

/** True from 9 AM up to 7 PM India time, Monday to Saturday. */
export function officeOpen(now: number): boolean {
  const ist = new Date(now + IST_MS);
  const minute = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return ist.getUTCDay() !== 0 && minute >= OPEN_MINUTE && minute < CLOSE_MINUTE;
}

// ------------------------------------------------------------------ small pieces

/** `.tile.s` with an icon in the tile's own colour: the left of a list row. */
export function RowTile({ d, tone = 'blue', sw = 2 }: { d: string; tone?: Tone; sw?: number }) {
  return (
    <Tile small tone={tone}>
      <Icon d={d} size={18} color={tileFg(tone)} sw={sw} />
    </Tile>
  );
}

/** A real QR of the partner's own link, on white. */
export function LinkQr({ link, size, testID }: { link: string; size: number; testID: string }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={t2('QR code of your link')} style={styles.qr} testID={testID}>
      <QRCode value={link} size={size} color={C.navy} backgroundColor={C.white} />
    </View>
  );
}

// ------------------------------------------------------------------ the partner's saved details

export const PARTNER_ROLE_WORDS: Record<string, string> = {
  shop_owner: 'Shop owner',
  shop_staff: 'Shop staff',
  auto_driver: 'Auto or cab driver',
  security_guard: 'Security guard',
  existing_worker: 'Working person',
  other: 'Other',
};

const text = (value: DetailsValue | undefined): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);

export interface PartnerDetails {
  name: string | null;
  /** What the partner is: the picked role in the app's language, or the business as typed. */
  role: string | null;
  /** The area, with the PIN code when there is one. */
  area: string | null;
  locked: Partial<Record<string, DetailsLockReason>>;
}

/** What the server has saved about the partner (GET /me/profiles/:id/details). Null while loading or when it cannot be read. */
export function usePartnerDetails(profileId: string): PartnerDetails | null {
  const api = useCustomerApi();
  const details = useQuery({ queryKey: ['details', profileId], queryFn: () => api.profileDetails(profileId), enabled: profileId !== '' });
  const values = details.data?.values;
  if (!values) return null;
  const picked = text(values.individualRole);
  const kind = text(values.partnerBusinessType);
  const shop = text(values.partnerBusinessName);
  const role = (picked ? PARTNER_ROLE_WORDS[picked] : null) ?? (kind ? BUSINESS_KIND_WORDS[kind] : null) ?? null;
  return {
    name: text(values.name),
    role: shop ? asTyped(shop) : role ? t2(role) : null,
    area: [text(values.locality), text(values.pincode)].filter(Boolean).join(' · ') || null,
    locked: details.data?.locked ?? {},
  };
}

// ------------------------------------------------------------------ the partner's card

/** Rewards the server says are due or approved and not sent yet. */
export function waitingPaise(home: ReferralHome): number {
  return home.money.duePaise + home.money.approvedPaise;
}

interface PartnerCardProps {
  name: string;
  code: string | null;
  role?: string | null;
  area?: string | null;
  /** The reward for one person who joins, in paise; null when the server gives none. */
  reward: number | null;
  home: ReferralHome;
  /** Tapping the card opens the partner's details. */
  onPress?: () => void;
}

/** The dark blue Partner ID card. VERIFIED only when the server says this partner's own ID check is done. */
export function PartnerCard({ name, code, role, area, reward, home, onPress }: PartnerCardProps) {
  const waiting = waitingPaise(home);
  const done = checksDone(home);
  const total = Object.keys(home.steps).length;
  const money = waiting > 0 ? t2('{amount} waiting', { amount: rupees(waiting) }) : done === total ? t2('Checks done') : t2('{n} of {total} checks', { n: done, total });
  return (
    <IdCard
      kind={t2('PARTNER ID')}
      verified={home.steps.idCheck === 'done'}
      photoHint={home.steps.selfie === 'done' ? 'Photo added' : 'Add photo'}
      name={asTyped(name)}
      line1={role ?? undefined}
      line2={area ?? undefined}
      chips={[code, reward !== null ? t2('{amount} per joining', { amount: rupees(reward) }) : null].filter((chip): chip is string => Boolean(chip))}
      foot={[t2('{n} referred', { n: home.referrals.length }), money, onPress ? t2('Edit ›') : t2('{amount} paid', { amount: rupees(home.money.paidPaise) })]}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  qr: { padding: 10, borderRadius: 14, backgroundColor: C.white },
});
