import { HttpStatus } from '@nestjs/common';
import { codedError } from '../../common/http/coded-error';
import { sameIndianMobile } from '../../common/phone/indian-mobile';

/**
 * Owner, 28 Dec 2026: "whose link will be sent to them only". A person's consent and payment links go only to a number
 * saved on their own record: the main number, the WhatsApp number, or a saved extra number.
 */
export type OwnNumberSubject = 'job_seeker' | 'business';

export interface OwnNumber {
  /** 'main', 'whatsapp' or the id of a saved extra number: what `to` takes. */
  key: string;
  label: string;
  phone: string;
}

/** Only these reads are used, so a test double needs nothing else. */
interface Db {
  jobSeeker: { findUnique: (args: never) => unknown };
  business: { findUnique: (args: never) => unknown };
  extraContactNumber: { findMany: (args: never) => unknown };
}

export const SAVE_NUMBER_FIRST_MESSAGE = 'A link goes only to a number saved on their record. Save this number on the profile first, then send.';

export const saveNumberFirst = () => codedError(HttpStatus.BAD_REQUEST, 'SAVE_NUMBER_FIRST', SAVE_NUMBER_FIRST_MESSAGE);

export async function ownNumbers(db: unknown, subjectType: OwnNumberSubject, subjectId: string): Promise<OwnNumber[]> {
  const reader = db as Db;
  const read = (model: { findUnique: (args: never) => unknown }, select: Record<string, true>) =>
    model.findUnique({ where: { id: subjectId }, select } as never) as Promise<Record<string, string | null> | null>;
  const record = subjectType === 'job_seeker'
    ? await read(reader.jobSeeker, { phone: true, whatsappPhone: true })
    : await read(reader.business, { phone: true, contactWhatsAppPhone: true });
  const extras = await (reader.extraContactNumber.findMany({
    where: { subjectType, subjectId }, select: { id: true, name: true, phone: true }, orderBy: { createdAt: 'asc' },
  } as never) as Promise<Array<{ id: string; name: string; phone: string }>>);
  const out: OwnNumber[] = [];
  const add = (key: string, label: string, phone: string | null | undefined) => {
    if (phone && !out.some((n) => sameIndianMobile(n.phone, phone))) out.push({ key, label, phone });
  };
  add('main', 'Main number', record?.phone);
  add('whatsapp', 'WhatsApp number', record?.whatsappPhone ?? record?.contactWhatsAppPhone);
  for (const extra of extras) add(extra.id, extra.name, extra.phone);
  return out;
}

export async function assertOwnNumber(db: unknown, subjectType: OwnNumberSubject, subjectId: string, phone: string): Promise<void> {
  const numbers = await ownNumbers(db, subjectType, subjectId);
  if (!numbers.some((n) => sameIndianMobile(n.phone, phone))) throw saveNumberFirst();
}

/** The number named by `to` ('main', 'whatsapp' or a saved extra number's id); undefined when none was named. */
export async function resolveTo(db: unknown, subjectType: OwnNumberSubject, subjectId: string, to: unknown): Promise<string | undefined> {
  if (to === undefined || to === null || to === '') return undefined;
  if (typeof to !== 'string') throw saveNumberFirst();
  const numbers = await ownNumbers(db, subjectType, subjectId);
  // 'whatsapp' when it is the same as the main number is the main number.
  const found = numbers.find((n) => n.key === to) ?? (to === 'whatsapp' ? numbers.find((n) => n.key === 'main') : undefined);
  if (!found) throw saveNumberFirst();
  return found.phone;
}
