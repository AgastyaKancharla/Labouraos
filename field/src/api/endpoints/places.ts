import type { ApiClient } from '../client';

/** POST /maps-link/places/autocomplete (src/modules/maps-link): business-name suggestions from Google, off without a key. */
export interface PlaceSuggestions {
  enabled: boolean;
  suggestions: { placeId: string; name: string; secondary: string }[];
  unavailable?: boolean;
}

/** POST /maps-link/places/details: the chosen place's address and pin. */
export interface PlaceChosen {
  placeId: string;
  formattedAddress: string | null;
  latitude: number;
  longitude: number;
  address: {
    shopNumber: string | null;
    street: string | null;
    area: string | null;
    city: string | null;
    state: string | null;
    pincode: string | null;
    displayName: string | null;
    landmark?: string | null;
  };
  /** A Google Maps link with the pin: the business's Maps proof. */
  mapsLink: string;
}

/** "Find the business on Google" (owner approved, 20 Dec 2026): one session token covers the typing and the pick. */
export function placesApi(api: ApiClient) {
  return {
    /** `area` (owner, 21 Dec 2026): localities and neighbourhoods for the job seeker's area boxes, not shops. */
    autocomplete: (text: string, sessionToken: string, kind?: 'business' | 'area') =>
      api.post<PlaceSuggestions>('/maps-link/places/autocomplete', { text, sessionToken, ...(kind === 'area' ? { kind } : {}) }),
    details: (placeId: string, sessionToken: string) => api.post<PlaceChosen>('/maps-link/places/details', { placeId, sessionToken }),
  };
}
