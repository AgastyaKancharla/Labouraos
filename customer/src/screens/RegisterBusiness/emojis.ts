import type { BusinessType } from '@/api/types';

/** The picture on each tile of the step-by-step business form (7 Dec 2026, owner-approved design). */
export const BUSINESS_TYPE_EMOJI: Record<string, string> = {
  restaurant_hotel: '🍽️',
  bakery: '🥐',
  retail_shop: '🏪',
  supermarket: '🛒',
  apartment_society: '🏢',
  office: '💼',
  factory: '🏭',
  warehouse: '📦',
  hospital_clinic: '🏥',
  construction: '🏗️',
  security_agency: '🛡️',
  salon: '💇',
  other: '➕',
} satisfies Partial<Record<BusinessType, string>>;

/** Trade pictures by the trade's name from the server; a trade without one shows a dot (the tile grid's fallback). */
export const TRADE_EMOJI: Record<string, string> = {
  Cook: '🍳',
  Housekeeping: '🧹',
  'Kitchen helper': '🥗',
  Waiter: '🍽️',
  Driver: '🚗',
  'Delivery rider': '🛵',
  'Security guard': '🛡️',
  Electrician: '💡',
  Plumber: '🔧',
  Carpenter: '🪚',
  Painter: '🎨',
  'AC technician': '❄️',
  'Helper / loader': '📦',
  'Warehouse packer': '🏭',
  'Retail staff': '🛍️',
  'Caretaker / nanny': '👶',
};
