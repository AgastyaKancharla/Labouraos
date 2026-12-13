import type { PrismaService } from '../prisma/prisma.service';
import { normaliseIndianMobile, phoneLast4 } from '../phone/indian-mobile';
import { noCodeProofOn } from './no-code-proof';
import type { LinkTarget, ProofSubjectType } from './number-proof.types';

/** Only these columns are read, so a test double needs nothing else. */
type Db = Pick<PrismaService, 'jobSeeker' | 'business' | 'referral'>;

/** "XXXXXX1234": what an agent's screen shows of a number. */
export function maskedNumber(phone: string): string {
  return `XXXXXX${phoneLast4(phone)}`;
}

/** The plain warning shown to the agent when a link goes to a number other than the main phone. */
export function separateNumberWarning(phone: string): string {
  return `The link goes to ${maskedNumber(phone)}, not to the main phone. Make sure that is the WhatsApp number the person named.`;
}

/**
 * The one answer to "which number does a link go to?" (owner NEW RULE, 13 Dec 2026), used for every link send
 * (registration, consent, agreement, payment, vacancy links).
 *
 *   NO_CODE_PROOF=off  today's behaviour exactly: the main phone, never the WhatsApp number.
 *   NO_CODE_PROOF=on   the WhatsApp number when one is set (job seeker `whatsappPhone`, business `contactWhatsAppPhone`,
 *                      partner `whatsappPhone`), else the main phone. The proof (their "Hi", or a recorded call) must
 *                      be for that same number; with no WhatsApp at all and a family member's number named, the proof
 *                      is the recorded call on the main phone plus the typed WhatsApp number (see PagePassService).
 *
 * Returns null when the record or its phone is missing.
 */
export async function linkTargetPhone(
  db: Db,
  subjectType: ProofSubjectType | string,
  subjectId: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<LinkTarget | null> {
  const numbers = await numbersOf(db, subjectType, subjectId);
  if (!numbers) return null;
  const mainPhone = normaliseIndianMobile(numbers.phone);
  if (!mainPhone) return null;
  const whatsapp = noCodeProofOn(env) && numbers.whatsapp ? normaliseIndianMobile(numbers.whatsapp) : null;
  const phone = whatsapp ?? mainPhone;
  const separateWhatsApp = phone !== mainPhone;
  return {
    phone,
    mainPhone,
    separateWhatsApp,
    last4: phoneLast4(phone),
    masked: maskedNumber(phone),
    warning: separateWhatsApp ? separateNumberWarning(phone) : null,
  };
}

async function numbersOf(db: Db, subjectType: string, subjectId: string): Promise<{ phone: string; whatsapp: string | null } | null> {
  if (subjectType === 'job_seeker') {
    const row = await db.jobSeeker.findUnique({ where: { id: subjectId }, select: { phone: true, whatsappPhone: true } });
    return row ? { phone: row.phone, whatsapp: row.whatsappPhone } : null;
  }
  if (subjectType === 'business') {
    const row = await db.business.findUnique({ where: { id: subjectId }, select: { phone: true, contactWhatsAppPhone: true } });
    return row ? { phone: row.phone, whatsapp: row.contactWhatsAppPhone } : null;
  }
  if (subjectType === 'referral') {
    const row = await db.referral.findUnique({ where: { id: subjectId }, select: { phone: true, whatsappPhone: true } });
    return row ? { phone: row.phone, whatsapp: row.whatsappPhone } : null;
  }
  return null;
}
