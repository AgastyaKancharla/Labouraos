import type { DotShape, WorkPhoto } from './images';
import type { IconName } from './ui/icons';

/** Each kind of work of the design: its photo, its dot-art picture and its line icon. */
const KINDS: readonly [word: RegExp, photo: WorkPhoto, shape: DotShape, icon: IconName][] = [
  [/courier/, 'courier', 'scooter', 'scooter'],
  [/deliver|rider/, 'delivery-rider', 'scooter', 'scooter'],
  [/forklift/, 'forklift-operator', 'box', 'box'],
  [/driver|chauffeur/, 'driver', 'car', 'auto'],
  [/hotel cook|chef/, 'hotel-cook', 'hat', 'chef'],
  [/kitchen/, 'kitchen-helper', 'hat', 'chef'],
  [/cook/, 'cook', 'hat', 'chef'],
  [/room/, 'room-attendant', 'broom', 'bed'],
  [/housekeep|maid/, 'housekeeping-staff', 'broom', 'broom'],
  [/clean|sweep/, 'cleaner', 'broom', 'broom'],
  [/iron|laundry/, 'laundry-ironing', 'shirt', 'shirt'],
  [/supervisor/, 'security-supervisor', 'guard', 'guard'],
  [/watchm/, 'watchman', 'guard', 'guard'],
  [/secur|guard/, 'security-guard', 'guard', 'guard'],
  [/billing|cashier|counter/, 'counter-billing', 'laptop', 'pricetag'],
  [/sales|shop/, 'sales-staff', 'sale', 'pricetag'],
  [/waiter|steward|captain/, 'waiter', 'tray', 'cloche'],
  [/electric/, 'electrician', 'bolt', 'zap'],
  [/carpent/, 'carpenter', 'tools', 'tool'],
  [/mason/, 'mason', 'tools', 'tool'],
  [/quality/, 'quality-checker', 'gear', 'check'],
  [/machine|operator/, 'machine-operator', 'gear', 'gear'],
  [/pick/, 'picker-packer', 'box', 'box'],
  [/pack/, 'packing-staff', 'box', 'box'],
  [/stock|store helper/, 'stock-helper', 'box', 'box'],
  [/load/, 'loader', 'box', 'box'],
  [/site|construct/, 'site-helper', 'tools', 'tool'],
  [/clinic/, 'clinic-receptionist', 'call', 'phone'],
  [/front desk/, 'front-desk', 'call', 'phone'],
  [/reception/, 'receptionist', 'call', 'phone'],
  [/telecall|caller/, 'telecaller', 'call', 'phone'],
  [/data entry|office|computer/, 'data-entry', 'laptop', 'doc'],
  [/nurs/, 'nursing-assistant', 'heart', 'heart'],
  [/ward|patient/, 'ward-attendant', 'heart', 'heart'],
  [/hair|barber/, 'hair-stylist', 'scissors', 'scissors'],
  [/beaut/, 'beautician', 'scissors', 'scissors'],
  [/spa|massage/, 'spa-therapist', 'heart', 'heart'],
  [/helper/, 'kitchen-helper', 'box', 'box'],
];

export interface WorkLook {
  /** Null: a kind of work without a photo of its own. The page then shows the dot-art picture, never a wrong photo. */
  photo: WorkPhoto | null;
  shape: DotShape;
  icon: IconName;
}

/** How a kind of work looks, from its English name ("Delivery Boy", "Cook"). */
export function workLook(name: string | null | undefined): WorkLook {
  const text = (name ?? '').toLowerCase();
  const kind = KINDS.find(([word]) => word.test(text));
  return kind ? { photo: kind[1], shape: kind[2], icon: kind[3] } : { photo: null, shape: 'tools', icon: 'bag' };
}
