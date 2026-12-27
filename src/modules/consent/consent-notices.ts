/**
 * The job seeker's six itemised consent ticks, word for word as in Part B of the Job Seeker Terms.
 * Notice 1.4 (terms 1.5, owner, 26 Dec 2026): the same six purposes in short, plain words; the details moved to the
 * privacy notice and the ID page. Nothing new is asked, so a consent given under 1.3 stays good (STILL_GOOD_NOTICE_VERSIONS).
 * `withdrawal` is the document's "If you withdraw it later" column.
 *
 * The English is the owner-approved text (English only, rev 193). Consents
 * given under 1.0 / 1.1 stay valid until the
 * person accepts 1.2 (re-consent, legal-document.service.ts).
 */
export type ConsentNotice = { title: string; description: string; withdrawal: string };

/**
 * Notice version 1.3 (Master Guide rev 211, "Decided 25 Nov"): the line every consent page shows a job
 * seeker above the ticks, word for word. The order is Consent → Selfie → Payment → ID check, so the
 * 30 days wait for the ID check. Someone who consented under 1.2 is asked again (re-consent).
 */
export const GUARANTEE_START_NOTICE = 'Your 30 days start only after your government ID is verified. Until then your registration is paused.';

export const CONSENT_NOTICES: Record<string, Record<'en', ConsentNotice>> = {
  job_matching: {
    en: {
      title: '1. Find jobs for me',
      description:
        'Laboura may use my details to find jobs that suit me.',
      withdrawal: 'Laboura stops matching you. After paying, this ends your refund.',
    },
  },
  profile_sharing: {
    en: {
      title: '2. Show me to businesses',
      description:
        'Businesses may see my first name, photo, age, work, experience, languages, distance, the pay I want and that my ID is checked. My full name is not shown before an interview is fixed. My phone number is never shown.',
      withdrawal: 'Businesses stop seeing your card. After paying, this ends your refund.',
    },
  },
  call_recording: {
    en: {
      title: '3. Record my calls',
      description:
        "My calls with Laboura, and with businesses through Laboura's number, are recorded to check quality and settle complaints. They are kept for 1 year.",
      withdrawal: 'Laboura cannot call you through its system. After paying, this ends your refund.',
    },
  },
  aadhaar_verification: {
    // Exactly what is read, kept and never kept: terms, Part A, clause 12 (Guide, "Aadhaar verification", 14 Nov).
    en: {
      title: '4. Check my ID',
      description:
        'Laboura may check my Aadhaar QR, or my PAN, driving licence or voter ID, to confirm my name and that I am 18 or older. Aadhaar is my choice. Laboura never keeps my full Aadhaar number or a picture of my Aadhaar card. What is kept is written in Part A, clause 12.',
      withdrawal: 'The check already done stays recorded as a result only. You cannot be matched without a verified ID.',
    },
  },
  job_updates: {
    en: {
      title: '5. Tell me about my jobs',
      description:
        'Laboura may call me and send me WhatsApp, SMS and app messages about jobs, interviews and payments.',
      withdrawal: 'Job alerts stop. Your refund is not affected. Messages you need for an offer or interview you are already part of still reach you.',
    },
  },
  promotions: {
    en: {
      title: '6. Offers and news (optional)',
      description:
        'Laboura may send me offers and news. I can say no and still use everything.',
      withdrawal: 'Promotions stop. Nothing else changes.',
    },
  },
};
