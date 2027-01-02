export interface CreateJobSeekerDto {
  name: string;
  phone: string;
  /** The typed code. Not sent with NO_CODE_PROOF=on (an agent's form then sends `proofMethod`). */
  otpRequestId?: string;
  /**
   * NO_CODE_PROOF=on, gate agent_form: what the agent pressed instead of a code. The server finds the proof itself:
   * `whatsapp_inbound` (the number sent Hi to Laboura's WhatsApp) or `recorded_call` (the agent's own answered call).
   */
  proofMethod?: 'whatsapp_inbound' | 'recorded_call';
  /**
   * NO_CODE_PROOF=on: a form opened from a call sends the server's 30-minute reference (from the dial pad's answer) instead of `phone`,
   * so the number never reaches the browser.
   */
  phonePrefillRef?: string;
  /** NO_CODE_PROOF=on: a separate WhatsApp number the registration link goes to (the person's own or a family member's). */
  whatsappPhone?: string | null;
  /** Ignored: English only (rev 193). Older clients may still send it. */
  messageLanguage?: string;
  bestTimeToCall?: '09-12' | '12-15' | '15-18' | '18-21' | '09-21';
  dateOfBirth: string;
  gender: string;
  heardFrom: 'toll_free_missed_call' | 'ad' | 'referral_partner' | 'field_visit' | 'social_media' | 'walk_in' | 'other' | 'laboura_app' | 'whatsapp';
  locality: string;
  pincode: string;
  /** Optional (owner, 19 Dec 2026: no map pin on the forms): the server takes the area's or PIN code's centre. */
  latitude?: number | null;
  longitude?: number | null;
  travelDistanceKm: number;
  /** Owner, 21 Dec 2026: up to 3 preferred work areas, by name in our Area list; one travelDistanceKm applies to all. */
  preferredLocalities?: string[];
  trades: Array<{ trade: string; yearsExperience: number }>;
  availableFrom: string;
  lookingSince?: string | null;
  minSalary: number;
  maxSalary: number;
  salaryPeriod: 'monthly' | 'daily';
  shiftPreference: 'day' | 'night' | 'rotational' | 'any';
  jobType: 'full_time' | 'part_time' | 'live_in';
  spokenLanguages: string[];
  /** Optional: what he wants besides the pay, from VACANCY_EXTRAS. */
  wantedExtras?: string[];
  referredById?: string;
  /** Owner, 21 Dec 2026: required from the CEO, a Manager or a Team Lead (the agent who handles it); refused from an agent. */
  forStaffId?: string;
  city?: string;
  [key: string]: unknown;
}
