import { Injectable } from '@nestjs/common';
import { MapsLinkService, OWNER_PLACES_LIMITS } from '../maps-link/maps-link.service';

type Body = Record<string, unknown>;

/** Rounded to about a kilometre: enough to put the near shops first, and not where the person stands. */
function roughly(body: Body): { latitude: number; longitude: number } | null {
  const latitude = typeof body.latitude === 'number' ? Math.round(body.latitude * 100) / 100 : Number.NaN;
  const longitude = typeof body.longitude === 'number' ? Math.round(body.longitude * 100) / 100 : Number.NaN;
  return latitude >= 6 && latitude <= 38 && longitude >= 68 && longitude <= 98 ? { latitude, longitude } : null;
}

/**
 * The business sign-up finds the shop on Google (owner, 27 Dec 2026: "if the business is in Google, it should come up").
 * The owner picks it and checks the pin himself; nothing is saved here. The limits are an owner's (one shop), with Google's
 * daily cap over everybody (GOOGLE_PLACES_DAILY_CAP).
 */
@Injectable()
export class CustomerShopSearchService {
  constructor(private readonly maps: MapsLinkService) {}

  search(accountId: string, body: Body) {
    return this.maps.placesAutocomplete(`customer:${accountId}`, body.text, body.sessionToken, 'business', OWNER_PLACES_LIMITS, roughly(body));
  }

  async pick(accountId: string, body: Body) {
    const place = await this.maps.placeDetails(`customer:${accountId}`, body.placeId, body.sessionToken, OWNER_PLACES_LIMITS);
    return {
      latitude: place.latitude,
      longitude: place.longitude,
      address: place.formattedAddress,
      shopNumber: place.address.shopNumber,
      street: place.address.street,
      area: place.address.locality ?? place.address.area,
      city: place.address.city,
      pincode: place.address.pincode,
      mapsLink: place.mapsLink,
    };
  }
}
