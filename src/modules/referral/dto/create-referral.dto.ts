export interface CreateReferralDto {
  name: string;
  phone?: string;
  mobileNumber?: string;
  type: 'individual' | 'business';
  /** Owner, 21 Dec 2026: required from the CEO, a Manager or a Team Lead (the agent who handles it); refused from an agent. */
  forStaffId?: string;
  /** Required, except when a form opened from a call says `whatsappSameAsPhone`. */
  whatsappPhone?: string;
  /** NO_CODE_PROOF=on: a form opened from a call sends the server's 30-minute reference instead of `phone`. */
  phonePrefillRef?: string;
  /** With `phonePrefillRef`: "This is their WhatsApp number" (the server fills the WhatsApp number with the number from the call). */
  whatsappSameAsPhone?: boolean;
  /** Ignored: English only (rev 193). Older clients may still send it. */
  language?: string;
  individualRole?: 'auto_driver' | 'shop_staff' | 'shop_owner' | 'security_guard' | 'existing_worker' | 'other';
  businessId?: string;
  partnerBusinessType?: string;
  partnerBusinessName?: string;
  locality: string;
  pincode: string;
  latitude?: number;
  longitude?: number;
  heardFrom: 'toll_free_missed_call' | 'ad' | 'referral_partner' | 'field_visit' | 'social_media' | 'walk_in' | 'other' | 'laboura_app' | 'whatsapp';
  /** The typed code. Not sent with NO_CODE_PROOF=on (an agent's form then sends `proofMethod`). */
  otpRequestId?: string;
  /** NO_CODE_PROOF=on, gate agent_form: whatsapp_inbound (Hi from the WhatsApp number) or recorded_call (the agent's own answered call). */
  proofMethod?: 'whatsapp_inbound' | 'recorded_call';
  city?: string;
}
