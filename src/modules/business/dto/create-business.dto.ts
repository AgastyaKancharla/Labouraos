export class VisitDto {
  latitude!: number;
  longitude!: number;
  selfieUrl?: string;
  selfieHash?: string;
  visitedAt?: string | Date;
}

export class BusinessBranchDto {
  name!: string;
  shopNumber?: string;
  street?: string;
  landmark?: string;
  address?: string;
  locality?: string;
  pincode?: string;
  latitude?: number;
  longitude?: number;
  contactPersonName!: string;
  contactPersonRole!: string;
  contactPersonPhone!: string;
  contactWhatsAppPhone?: string;
  contactLanguage?: string;
  /** The typed code (not sent with NO_CODE_PROOF=on). */
  otpRequestId?: string;
  /** NO_CODE_PROOF=on: whatsapp_inbound or recorded_call, as on the owner's number. */
  proofMethod?: 'whatsapp_inbound' | 'recorded_call';
}

export class BusinessStaffNeedDto {
  trade!: string;
  headcount!: number;
  salaryMinPaise!: number;
  salaryMaxPaise!: number;
  shift!: string;
  startDate!: string;
  branchName?: string;
  salaryPeriod?: string;
  /** Experience needed in years (0 = fresher OK); saved on the draft vacancy. */
  experienceRequiredYears?: number;
  /** Owner, 21 Dec 2026: what the business gives with the job (food, stay, transport, uniform, PF/ESI, overtime, incentives). */
  extras?: string[];
}

export class CreateBusinessDto {
  name!: string;
  /** Owner, 21 Dec 2026: required from the CEO, a Manager or a Team Lead: the call agent who follows it up. Refused from an agent. */
  forStaffId?: string;
  /** Owner, 21 Dec 2026: optional field agent for the shop visit (a senior's save only). */
  fieldAgentId?: string;
  /**
   * Laboura Field: the shop visit (FA20–FA22) this business is registered
   * from. Its GPS, name-board photo and proof selfie are the in-person proof.
   */
  fieldVisitId?: string;
  legalName?: string;
  familyName?: string;
  ownerName?: string;
  address?: string;
  locality?: string;
  contactPerson?: string;
  additionalContactName?: string;
  additionalContactPhone?: string;
  phone?: string;
  mobileNumber?: string;
  otpRequestId?: string;
  /** NO_CODE_PROOF=on: a form opened from a call sends the server's 30-minute reference instead of `phone`. */
  phonePrefillRef?: string;
  /** NO_CODE_PROOF=on, gate agent_form: what the agent pressed instead of a code (whatsapp_inbound or recorded_call). */
  proofMethod?: 'whatsapp_inbound' | 'recorded_call';
  gstNumber?: string;
  businessType?: string;
  /** 22 Nov: "Other (type it)" — required from staff when businessType is other. */
  businessTypeOther?: string;
  employeeCount?: number;
  staffNeeded?: string[];
  staffNeededRows?: BusinessStaffNeedDto[];
  branches?: BusinessBranchDto[];
  contactPersonName?: string;
  contactPersonRole?: string;
  contactWhatsAppPhone?: string;
  contactLanguage?: string;
  employeeCountBand?: string;
  yearsInOperationBand?: string;
  openingTime?: string;
  closingTime?: string;
  workingDays?: string[];
  shopNumber?: string;
  street?: string;
  landmark?: string;
  pincode?: string;
  licenceNumber?: string;
  shopEstablishmentNumber?: string;
  udyamNumber?: string;
  pan?: string;
  fssaiNumber?: string;
  /** 26 Nov: other licences ({ kind, number }), see other-licences.ts. */
  otherLicences?: Array<{ kind: string; number: string }>;
  /** 25 Nov (rev 211, B1): runs from the owner's home (home kitchen, tiffin, tailoring): the second owner photo is the FSSAI licence held by the owner. */
  runsFromHome?: boolean;
  /** 25 Nov (rev 211, B2): a Google Maps link to the shop, one of the proofs (the server reads its pin). */
  mapsLink?: string;
  noDocuments?: boolean;
  /** One-link onboarding (16 Dec 2026): send the owner's one link on save (default true). Only `false` skips it. */
  sendAgreementLink?: boolean;
  /** How that link goes: WhatsApp first (default) or SMS. */
  linkChannel?: string;
  /**
   * Owner, 19 Dec 2026: the agent picks the fee plan on the form ('starter' = ₹499 first person, no replacement;
   * 'guarantee' = 15% with the guarantee, ₹499 now; 'full_at_selection' = 15% at selection, nothing now); the owner's link then only asks him to pay, never to choose.
   */
  firstHirePlan?: string;
  yearsInOperation?: number;
  hiringFrequency?: string;
  billingName?: string;
  billingAddress?: string;
  billingEmail?: string;
  heardFrom?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  businessLatitude?: number;
  businessLongitude?: number;
  visitLatitude?: number;
  visitLongitude?: number;
  selfieUrl?: string;
  selfieHash?: string;
  visitedAt?: string | Date;
  visit?: VisitDto;
}

export class RecordVisitDto {
  latitude!: number;
  longitude!: number;
  selfieUrl?: string;
  selfieHash?: string;
  visitedAt?: string | Date;
  purpose?: string;
  ownerOtpRequestId?: string;
  ownerOtpCode?: string;
  assignmentId?: string;
}
