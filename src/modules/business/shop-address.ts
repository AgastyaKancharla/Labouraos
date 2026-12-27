export interface ShopAddressParts {
  shopNumber?: string | null;
  street?: string | null;
  landmark?: string | null;
  locality?: string | null;
  pincode?: string | null;
}

/**
 * The one-line address of a business whose form asks only for the parts (the Laboura app): "12, 4th Cross, Near the bus stand,
 * Jayanagar, 560041". Null without a street or a shop number, because the area alone does not lead anybody to the door.
 */
export function shopAddressFrom(parts: ShopAddressParts): string | null {
  const clean = (value?: string | null) => value?.trim() || null;
  if (!clean(parts.shopNumber) && !clean(parts.street)) return null;
  return [parts.shopNumber, parts.street, parts.landmark, parts.locality, parts.pincode].map(clean).filter(Boolean).join(', ').slice(0, 300);
}
