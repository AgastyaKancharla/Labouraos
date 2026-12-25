import type { ReactNode } from 'react';
import type { ReferralHome } from '@/api/types';
import { PartnerHome } from './PartnerHome';
import { PartnerStart } from './PartnerStart';

/** Redesign (7 Dec 2026): "getting started" until terms, selfie, ID check and UPI are done, then the partner Home. */
export function PartnerHomeSwitch(props: { profileId: string; home: ReferralHome; onRefresh: () => void; refreshing: boolean; notice?: ReactNode }) {
  const ready = Object.values(props.home.steps).every((s) => s === 'done');
  return ready ? <PartnerHome {...props} /> : <PartnerStart {...props} />;
}
