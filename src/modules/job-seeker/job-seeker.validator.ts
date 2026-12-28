import { BadRequestException } from '@nestjs/common';
import { VACANCY_EXTRAS, wantedExtrasFrom } from '../vacancy/vacancy.constants';
import { CreateJobSeekerDto } from './dto/create-job-seeker.dto';
import { isIndianMobile, requireIndianMobile } from '../../common/phone/indian-mobile';
import { candidateAge } from '../vacancy/interview-result-window';

/**
 * A mobile number field may hold 91 and the 10 digits (919876543210), which is
 * 12 digits like an Aadhaar number. It is let through only in a phone field and
 * only when it is an Indian mobile; it is then saved as +91 and the 10 digits,
 * never as the 12 typed. Every other field keeps the full Aadhaar check.
 */
function isMobileNumberField(key: string, value: string): boolean {
  const lower = key.toLowerCase();
  return (lower.endsWith('phone') || lower === 'mobilenumber') && isIndianMobile(value);
}

export const REGISTRATION_WINDOWS = {
  '09-12': ['09:00', '12:00'],
  '12-15': ['12:00', '15:00'],
  '15-18': ['15:00', '18:00'],
  '18-21': ['18:00', '21:00'],
  // "Any time" (the default). Owner decision, 5 Dec 2026: there is no calling
  // window, so any time means the whole day. The key stays '09-21' so forms and
  // installed apps that send it keep working.
  '09-21': ['00:00', '23:59'],
} as const;

export const HEARD_FROM_VALUES = [
  'toll_free_missed_call', 'ad', 'referral_partner', 'field_visit',
  'social_media', 'walk_in', 'other',
  // Signed up themselves in the Laboura app (customer app proposal C3).
  'laboura_app',
  // Wrote to Laboura on WhatsApp (Master Guide rev 202, 21 Nov).
  'whatsapp',
] as const;

export const SHIFT_PREFERENCES = ['day', 'night', 'rotational', 'any'] as const;
export const JOB_TYPES = ['full_time', 'part_time', 'live_in'] as const;

export type ValidatedJobSeekerRegistration = {
  name: string;
  phone: string;
  preferredCallWindowStart: string;
  preferredCallWindowEnd: string;
  dateOfBirth: Date;
  availableFrom: Date | null;
  lookingSince: Date | null;
  wantedExtras: string[];
  trades: Array<{ trade: string; yearsExperience: number }>;
  spokenLanguages: string[];
};

export function validateJobSeekerRegistration(
  dto: CreateJobSeekerDto,
  adultMinimumAge: number,
  now: Date,
  /**
   * `staffForm` (owner, 28 Dec 2026, "nothing should block onboarding"): a staff registration needs only the name,
   * mobile, date of birth, area, trade and the lowest pay. Anything else left empty is saved as not given.
   */
  options: { otpRequired?: boolean; staffForm?: boolean } = {},
): ValidatedJobSeekerRegistration {
  // PIN sign-in (owner, 10 Dec 2026): the customer app's own sign-up sends no code.
  const otpRequired = options.otpRequired !== false;
  const staff = options.staffForm === true;
  const given = (value: unknown) => !staff || (value !== undefined && value !== null && value !== '');
  const requiredText: Array<[string, unknown]> = [
    ['name', dto.name], ['phone', dto.phone], ...(otpRequired ? [['otpRequestId', dto.otpRequestId] as [string, unknown]] : []),
    ['locality', dto.locality], ...(staff ? [] : [['gender', dto.gender], ['pincode', dto.pincode]] as Array<[string, unknown]>),
  ];
  for (const [field, value] of requiredText) {
    if (typeof value !== 'string' || !value.trim()) {
      throw new BadRequestException(`${field} is required`);
    }
  }
  const phone = requireIndianMobile(dto.phone);
  // The field app no longer asks for a call time (26 Nov): when it is left out,
  // he can be called any time.
  const window = REGISTRATION_WINDOWS[dto.bestTimeToCall ?? '09-21'];
  if (!window) throw new BadRequestException('bestTimeToCall is invalid');
  if (given(dto.heardFrom) && !HEARD_FROM_VALUES.includes(dto.heardFrom)) {
    throw new BadRequestException('heardFrom is invalid');
  }
  if (given(dto.shiftPreference) && !SHIFT_PREFERENCES.includes(dto.shiftPreference)) {
    throw new BadRequestException('shiftPreference is invalid');
  }
  if (given(dto.jobType) && !JOB_TYPES.includes(dto.jobType)) {
    throw new BadRequestException('jobType is invalid');
  }
  if (!['monthly', 'daily'].includes(dto.salaryPeriod)) {
    throw new BadRequestException('salaryPeriod must be monthly or daily');
  }

  // Owner, 19 Dec 2026: the position is optional (the server fills it from the area or the PIN code); a sent one must be real.
  if (dto.latitude != null && (!Number.isFinite(dto.latitude) || dto.latitude < -90 || dto.latitude > 90)) {
    throw new BadRequestException('latitude must be between -90 and 90');
  }
  if (dto.longitude != null && (!Number.isFinite(dto.longitude) || dto.longitude < -180 || dto.longitude > 180)) {
    throw new BadRequestException('longitude must be between -180 and 180');
  }
  if (given(dto.travelDistanceKm) && (!Number.isSafeInteger(dto.travelDistanceKm) || dto.travelDistanceKm <= 0)) {
    throw new BadRequestException('travelDistanceKm must be a positive integer');
  }

  const dob = parseRegistrationDate(dto.dateOfBirth, 'dateOfBirth');
  if (calculateAge(dob, now) < adultMinimumAge) {
    throw new BadRequestException(`Job seeker must be at least ${adultMinimumAge} years old`);
  }
  const availableFrom = given(dto.availableFrom) ? parseRegistrationDate(dto.availableFrom, 'availableFrom') : null;
  // Optional since 26 Nov: the field app no longer asks it.
  const lookingSince = dto.lookingSince === undefined || dto.lookingSince === null || dto.lookingSince === ''
    ? null
    : parseRegistrationDate(dto.lookingSince, 'lookingSince');
  validateSalaryRange(dto.minSalary, given(dto.maxSalary) ? dto.maxSalary : dto.minSalary);

  if (!Array.isArray(dto.trades) || dto.trades.length < 1 || dto.trades.length > 3) {
    throw new BadRequestException('One to three trades are required');
  }
  const trades = dto.trades.map((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      throw new BadRequestException(`trades[${index}] is invalid`);
    }
    const trade = typeof entry?.trade === 'string' ? entry.trade.trim().replace(/\s+/g, ' ') : '';
    if (!trade) throw new BadRequestException(`trades[${index}].trade is required`);
    if (!Number.isSafeInteger(entry.yearsExperience) || entry.yearsExperience < 0) {
      throw new BadRequestException(`trades[${index}].yearsExperience must be a nonnegative integer`);
    }
    return { trade, yearsExperience: entry.yearsExperience };
  });
  const tradeKeys = trades.map(({ trade }) => trade.toLocaleLowerCase('en-IN'));
  if (new Set(tradeKeys).size !== tradeKeys.length) {
    throw new BadRequestException('A trade cannot be listed more than once');
  }

  const languages = staff ? dto.spokenLanguages ?? [] : dto.spokenLanguages;
  if (!Array.isArray(languages) || (!staff && languages.length === 0)) {
    throw new BadRequestException('At least one spoken language is required');
  }
  const spokenLanguages = languages.map((language, index) => {
    if (typeof language !== 'string' || !language.trim()) {
      throw new BadRequestException(`spokenLanguages[${index}] is required`);
    }
    return language.trim();
  });
  if (new Set(spokenLanguages.map((language) => language.toLocaleLowerCase('en-IN'))).size !== spokenLanguages.length) {
    throw new BadRequestException('A spoken language cannot be listed more than once');
  }

  const wantedExtras = wantedExtrasFrom(dto.wantedExtras);
  if (!wantedExtras) throw new BadRequestException(`wantedExtras must be from: ${VACANCY_EXTRAS.join(', ')}`);

  return {
    wantedExtras,
    name: dto.name.trim(),
    phone,
    preferredCallWindowStart: window[0],
    preferredCallWindowEnd: window[1],
    dateOfBirth: dob,
    availableFrom,
    lookingSince,
    trades,
    spokenLanguages,
  };
}

function parseRegistrationDate(value: string, field: string): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException(`${field} must be a valid YYYY-MM-DD date`);
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException(`${field} must be a valid YYYY-MM-DD date`);
  }
  return parsed;
}

export function assertNoRawAadhaar(data: unknown): void {
  if (!data || typeof data !== 'object') {
    return;
  }

  const obj = data as Record<string, unknown>;
  for (const [key, value] of Object.entries(obj)) {
    if (key.toLowerCase().includes('aadhaar') || key.toLowerCase().includes('aadhar')) {
      throw new BadRequestException('Raw Aadhaar fields and numbers must never be submitted or stored');
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (isMobileNumberField(key, trimmed)) continue;
      // Check 12 consecutive digits or 4-4-4 format
      if (/^\d{12}$/.test(trimmed) || /^\d{4}\s\d{4}\s\d{4}$/.test(trimmed) || /^\d{4}-\d{4}-\d{4}$/.test(trimmed)) {
        throw new BadRequestException('Raw Aadhaar numbers must never be submitted or stored');
      }
    } else if (typeof value === 'number') {
      if (Number.isInteger(value) && value >= 100000000000 && value <= 999999999999) {
        throw new BadRequestException('Raw Aadhaar numbers must never be submitted or stored');
      }
    } else if (typeof value === 'object' && value !== null) {
      assertNoRawAadhaar(value);
    }
  }
}

export function validateCallWindow(start: string, end: string): void {
  if (!start || !end) {
    throw new BadRequestException('preferredCallWindowStart and preferredCallWindowEnd are required');
  }

  const timeRegex = /^([0-1][0-9]|2[0-3]):[0-5][0-9]$/;
  if (!timeRegex.test(start) || !timeRegex.test(end)) {
    throw new BadRequestException('Call window times must be times of day, like 9:00 AM');
  }

  const [startH, startM] = start.split(':').map(Number);
  const [endH, endM] = end.split(':').map(Number);
  const startMin = startH * 60 + startM;
  const endMin = endH * 60 + endM;

  // Any time of day (owner decision, 5 Dec 2026: no calling window).
  if (startMin > endMin) {
    throw new BadRequestException(
      'preferredCallWindowStart must not be later than preferredCallWindowEnd',
    );
  }
}

export function validateSalaryRange(minSalary: unknown, maxSalary: unknown): void {
  if (
    typeof minSalary !== 'number' ||
    typeof maxSalary !== 'number' ||
    !Number.isInteger(minSalary) ||
    !Number.isInteger(maxSalary) ||
    minSalary <= 0 ||
    maxSalary <= 0
  ) {
    throw new BadRequestException(
      'minSalary and maxSalary must be positive integers in paise',
    );
  }

  if (minSalary > maxSalary) {
    throw new BadRequestException(
      'minSalary cannot be greater than maxSalary',
    );
  }
}

/** Age in whole years on the IST day of `referenceDate` (18 from 00:00 IST on the 18th birthday). */
export function calculateAge(dob: Date, referenceDate: Date = new Date()): number {
  return candidateAge(dob, referenceDate);
}

export function validateJobSeekerAge(
  dob: Date | string | null | undefined,
  targetStatus: string,
  referenceDate: Date = new Date(),
): void {
  const requires18 = ['pending_activation', 'active', 'paused', 'deactivated', 'placed'].includes(
    targetStatus,
  );
  if (requires18) {
    if (!dob) {
      throw new BadRequestException(
        'dateOfBirth is required before status can move to pending_activation or beyond',
      );
    }
    const parsedDob = typeof dob === 'string' ? new Date(dob) : dob;
    if (Number.isNaN(parsedDob.getTime())) {
      throw new BadRequestException('Invalid dateOfBirth provided');
    }
    const age = calculateAge(parsedDob, referenceDate);
    if (age < 18) {
      throw new BadRequestException('Job seeker must be at least 18 years old');
    }
  }
}

