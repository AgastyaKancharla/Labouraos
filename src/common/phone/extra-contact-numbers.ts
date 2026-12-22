import type { PrismaService } from '../prisma/prisma.service';
import { mobileLookupValues } from './indian-mobile';

/**
 * Extra numbers (owner, 21 Dec 2026): up to 3 more numbers saved on a business or a job seeker
 * (`ExtraContactNumber`, src/modules/extra-number). A call or a WhatsApp chat from one of them is that record,
 * exactly where the main phone, the WhatsApp number and a business's additional contact are matched today.
 *
 * They never sign anyone in: the customer app, OTP "already registered" checks and the app's own phone lookups
 * keep to the record's main phone on purpose (an extra number belongs to someone else — a manager, a relative).
 */
export type ExtraNumberSubjectType = 'business' | 'job_seeker';

type Db = Pick<PrismaService, 'extraContactNumber'>;

/** The records (oldest saved first) that hold this number as an extra number. */
export async function extraNumberOwners(db: Db, phone: string): Promise<Array<{ subjectType: ExtraNumberSubjectType; subjectId: string; extraNumberId: string }>> {
  const values = mobileLookupValues(phone);
  // A unit-test double of the database without the table: nothing saved there.
  if (values.length === 0 || !db.extraContactNumber) return [];
  const rows = await db.extraContactNumber.findMany({
    where: { phone: { in: values } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, subjectType: true, subjectId: true },
  });
  return rows
    .filter((r) => r.subjectType === 'business' || r.subjectType === 'job_seeker')
    .map((r) => ({ subjectType: r.subjectType as ExtraNumberSubjectType, subjectId: r.subjectId, extraNumberId: r.id }));
}

/** The ids of records of one kind that hold this number as an extra number. */
export async function extraNumberSubjectIds(db: Db, phone: string, subjectType: ExtraNumberSubjectType): Promise<string[]> {
  return (await extraNumberOwners(db, phone)).filter((o) => o.subjectType === subjectType).map((o) => o.subjectId);
}

