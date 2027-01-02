export interface UpdateJobSeekerProfileDto {
  [key: string]: unknown;
  name?: string | null;
  phone?: string | null;
  reason?: string | null;
  dateOfBirth?: Date | string | null;
  gender?: string | null;
  whatsappPhone?: string | null;
  locality?: string | null;
  pincode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  travelDistanceKm?: number | null;
  preferredLocalities?: string[];
  /** Area name to km; a place left out uses travelDistanceKm. */
  preferredAreaKm?: Record<string, number> | null;
  anywhereInCity?: boolean;
  jobNeeds?: string[];
  willingToRelocate?: boolean | null;
  needsAccommodation?: boolean | null;
  salaryPeriod?: string | null;
  availableFrom?: Date | string | null;
  lookingSince?: Date | string | null;
  shiftPreference?: string | null;
  jobType?: string | null;
  currentlyWorking?: boolean | null;
  lastEmployer?: string | null;
  lastRole?: string | null;
  lastSalaryPaise?: number | null;
  educationLevel?: string | null;
  certificates?: string[];
  drivingLicenceType?: string | null;
  ownVehicle?: boolean | null;
  hasSmartphone?: boolean | null;
  keySkills?: string[];
  qualification?: string | null;
  currentSalaryPaise?: number | null;
  pausedAt?: Date | string | null;
}
