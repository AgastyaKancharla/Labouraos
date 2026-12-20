import type { ApiClient } from '../client';

/** GET /screens/call-registration/options — the managed list of Bengaluru areas. */
export interface Area {
  name: string;
  pincode: string;
  latitude: number;
  longitude: number;
}

/**
 * GET /trades — trade list with the usual salary range and legal minimum
 * (paise / month). `legalMinimumPaise` is for the business's zone when the
 * request names a business (rev 193), else Zone 1's (the default when unsure;
 * the server checks the real zone when the vacancy is sent to the owner).
 */
export interface Trade {
  /** 29 Nov: the "usually earns" hint range, never below the legal minimum (salaryMin/Max stay the market figures). */
  hintMinPaise?: number;
  hintMaxPaise?: number;
  id: string;
  name: string;
  salaryMinPaise: number;
  salaryMaxPaise: number;
  minimumWageLevel: string;
  legalMinimumPaise: number;
  legalMinimumPaiseByZone?: Record<'1' | '2' | '3', number>;
  zone?: number;
  /** Owner, 20 Dec 2026: Bengaluru pay for a fresher and an experienced person, a tip, other names. */
  category?: string | null;
  fresherMinPaise?: number | null;
  fresherMaxPaise?: number | null;
  experiencedMinPaise?: number | null;
  experiencedMaxPaise?: number | null;
  experiencedFromYears?: number;
  alsoCalled?: string[];
  payTip?: string | null;
}

export interface OtpSendResult {
  success?: boolean;
  requestId?: string;
  resendAvailableAt?: string;
  resendsLeft?: number;
  /** The number already belongs to a record (the server's one-phone-one-record rule); type and code only when visible. */
  alreadyRegistered?: boolean;
  type?: 'job_seeker' | 'business' | 'referral';
  code?: string;
  /** Older name of `code`, still accepted when reading (lib/otp-send.ts). */
  existingCode?: string;
}

export const registrationApi = (api: ApiClient) => ({
  options: () => api.get<{ city: string; areas: Area[]; areaAutoFillMaxMeters?: number }>('/screens/call-registration/options'),
  /** Owner, 18 Dec 2026: an area missing from the list is added from the form (POST /areas/quick). */
  addArea: (name: string, pincode?: string) => api.post<Area>('/areas/quick', { name, ...(pincode && /^\d{6}$/.test(pincode) ? { pincode } : {}) }),
  trades: () => api.get<Trade[]>('/trades'),
  /** Live: the contact person reads the code out. */
  sendOtp: (phone: string, requestId?: string, channel?: 'sms') =>
    api.post<OtpSendResult>('/otp/send', { phone, purpose: 'business_contact', ...(requestId ? { requestId } : {}), ...(channel ? { channel } : {}) }),
  verifyOtp: (requestId: string, code: string) => api.post<{ verified: boolean }>('/otp/verify', { requestId, code }),
  createBusiness: (body: Record<string, unknown>) => api.post<{ id: string; code: string; name: string; agreementLink?: { sent: boolean; sentBy?: string | null; expiresAt?: string | null; error?: string | null } }>('/businesses', body),
});
