import {
  AgreementDocumentStorage,
  SupabaseAgreementDocumentStorage,
  sharedMemoryAgreementDocumentStorage,
} from '../consent/agreement-document.storage';

/**
 * Issued letters (PDF) and scans of signed policy acknowledgements. Kept in the same private document store as
 * signed agreements, expense bills and staff papers (Supabase Storage when AGREEMENT_STORAGE_MODE is "supabase",
 * which production requires), under `staff-letters/<staffId>/` and `staff-policy-scans/<staffId>/`. Never public:
 * a file is read only through an HR route that writes an audit row.
 */
export const STAFF_LETTER_STORAGE = 'STAFF_LETTER_STORAGE';
export type StaffLetterStorage = AgreementDocumentStorage;

export function staffLetterStorageFactory(): StaffLetterStorage {
  return process.env.AGREEMENT_STORAGE_MODE === 'supabase' ? new SupabaseAgreementDocumentStorage() : sharedMemoryAgreementDocumentStorage;
}

export const SCAN_CONTENT_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
};
export const MAX_SCAN_BYTES = 10 * 1024 * 1024;

export interface ScanUpload {
  buffer: Buffer;
  mimetype: string;
  size?: number;
}

/** The first bytes agree with the type the browser said (a renamed .exe is not a PDF). */
export function scanMatchesType(mimetype: string, body: Buffer): boolean {
  const head = body.subarray(0, 16);
  const ascii = (from: number, to: number) => head.subarray(from, to).toString('latin1');
  switch (mimetype) {
    case 'application/pdf':
      return body.subarray(0, 1024).toString('latin1').includes('%PDF-');
    case 'image/jpeg':
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    case 'image/png':
      return head[0] === 0x89 && ascii(1, 4) === 'PNG';
    case 'image/webp':
      return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
    case 'image/heic':
      return ascii(4, 8) === 'ftyp';
    default:
      return false;
  }
}
