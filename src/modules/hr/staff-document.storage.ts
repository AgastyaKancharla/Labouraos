import {
  AgreementDocumentStorage,
  SupabaseAgreementDocumentStorage,
  sharedMemoryAgreementDocumentStorage,
} from '../consent/agreement-document.storage';

/**
 * Scans and photos of staff papers (HR plan 4.6). Kept in the same private document store as signed agreements
 * and expense bills (Supabase Storage when AGREEMENT_STORAGE_MODE is "supabase", which production requires),
 * under `staff-docs/<staffId>/`. Never public: a file is read only through the HR route, which writes an audit row.
 */
export const STAFF_DOCUMENT_STORAGE = 'STAFF_DOCUMENT_STORAGE';
export type StaffDocumentStorage = AgreementDocumentStorage;

export const STAFF_DOCUMENT_CONTENT_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
};
export const MAX_STAFF_DOCUMENT_BYTES = 10 * 1024 * 1024;

export function staffDocumentStorageFactory(): StaffDocumentStorage {
  return process.env.AGREEMENT_STORAGE_MODE === 'supabase' ? new SupabaseAgreementDocumentStorage() : sharedMemoryAgreementDocumentStorage;
}

export interface StaffDocumentUpload {
  buffer: Buffer;
  mimetype: string;
  size?: number;
  originalname?: string;
}
