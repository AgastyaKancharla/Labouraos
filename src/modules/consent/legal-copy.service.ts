import { createHmac } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { getJwtSecret } from '../../common/auth/jwt-secret';
import { PrismaService } from '../../common/prisma/prisma.service';
import { publicLink } from '../../common/public-link';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { signExpiringToken, verifyExpiringToken } from '../../common/signed-link-token';
import { AGREEMENT_DOCUMENT_STORAGE, AgreementDocumentStorage } from './agreement-document.storage';

export type CopySubjectType = 'job_seeker' | 'business' | 'referral';
const COPY_SUBJECTS: readonly CopySubjectType[] = ['job_seeker', 'business', 'referral'];
const DOCUMENT_KEY: Record<'job_seeker' | 'referral', string> = { job_seeker: 'job_seeker_terms', referral: 'referral_terms' };
/** A copy link works for 30 minutes (it is made fresh each time someone asks). */
export const COPY_LINK_VALID_DAYS = 1 / 48;
const CONTEXT = 'laboura:legal-copy:v1';
/** The registration-type links whose page may ask for the person's own signed copy. */
const LINK_SUBJECT: Record<string, CopySubjectType> = { registration: 'job_seeker', referral_registration: 'referral', business_agreement: 'business' };

function copyKey(): Buffer {
  return createHmac('sha256', getJwtSecret()).update(CONTEXT).digest();
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const PURPOSE_WORDS: Record<string, string> = {
  profile_storage: 'keep my profile', matching: 'match me with jobs', share_with_businesses: 'share my profile with businesses',
  aadhaar_verification: 'check my ID', call_recording: 'record calls', marketing: 'send me offers',
};

/**
 * 3 Dec 2026 (deep check items 12 and 13). A person's own signed copy, whenever they
 * want it: the job seeker's and referral partner's accepted terms (the exact text
 * they accepted, with who, when and how), and the business's signed agreement after
 * its 24-hour link has ended. Opened by a 30-minute signed link made for them — from
 * their registration page or from the Laboura app — and shown with "Save as PDF".
 */
@Injectable()
export class LegalCopyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly publicLinks: PublicLinkStoreService,
    @Inject(AGREEMENT_DOCUMENT_STORAGE) private readonly agreementStorage: AgreementDocumentStorage,
  ) {}

  linkFor(subjectType: CopySubjectType, subjectId: string, now: Date = new Date()): string {
    const token = signExpiringToken(copyKey(), `${subjectType}:${subjectId}`, COPY_LINK_VALID_DAYS, now);
    return publicLink(`/legal-copy/${subjectType}/${encodeURIComponent(subjectId)}?token=${encodeURIComponent(token)}`);
  }

  isValid(subjectType: string, subjectId: string, token: unknown, now: Date = new Date()): subjectType is CopySubjectType {
    return (COPY_SUBJECTS as readonly string[]).includes(subjectType) && verifyExpiringToken(copyKey(), `${subjectType}:${subjectId}`, token, now);
  }

  /** From a registration, partner terms or agreement link that has not expired (used or not). */
  async linkFromRegistrationToken(token: string, now: Date = new Date()): Promise<{ url: string }> {
    const row = await this.publicLinks.findByTokenAllowingUsed(token, now).catch(() => null);
    const subjectType = row ? LINK_SUBJECT[row.purpose] : undefined;
    if (!row || !subjectType) throw new BadRequestException('This link cannot open a signed copy');
    await this.copyFor(subjectType, row.subjectId);
    return { url: this.linkFor(subjectType, row.subjectId, now) };
  }

  async copyFor(subjectType: CopySubjectType, subjectId: string): Promise<{ html: string; title: string }> {
    if (subjectType === 'business') {
      const agreement = await this.prisma.businessAgreement.findFirst({
        where: { businessId: subjectId },
        orderBy: { signedAt: 'desc' },
        select: { documentStoragePath: true },
      });
      const body = agreement?.documentStoragePath ? await this.agreementStorage.get(agreement.documentStoragePath) : undefined;
      if (!body) throw new NotFoundException('There is no signed agreement yet');
      return { html: body.toString('utf8'), title: 'Your Laboura agreement' };
    }
    const acceptance = await this.prisma.legalAcceptance.findFirst({
      where: { subjectType, subjectId, documentKey: DOCUMENT_KEY[subjectType] },
      orderBy: { acceptedAt: 'desc' },
      include: { text: { select: { html: true } } },
    });
    if (!acceptance) throw new NotFoundException('You have not accepted the terms yet');
    const person = subjectType === 'job_seeker'
      ? await this.prisma.jobSeeker.findUnique({ where: { id: subjectId }, select: { name: true, code: true, phone: true } })
      : await this.prisma.referral.findUnique({ where: { id: subjectId }, select: { name: true, code: true, phone: true } });
    const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(acceptance.acceptedAt);
    const phone = person?.phone ? `******${person.phone.replace(/\D/g, '').slice(-4)}` : null;
    const how = acceptance.method === 'in_app' ? 'in the Laboura app' : 'on the link sent to their phone';
    const purposes = ((acceptance.purposes ?? []) as string[]).map((p: string) => PURPOSE_WORDS[p] ?? p.replace(/_/g, ' '));
    const title = subjectType === 'job_seeker' ? 'Your Laboura job seeker terms' : 'Your Laboura referral partner terms';
    const header = `<div style="border:1px solid #d6dbe4;border-radius:10px;padding:12px;margin:12px 0;background:#f6f8fb">`
      + `<h1 style="font-size:20px;margin:0 0 6px">${escapeHtml(title)}</h1>`
      + `<p style="margin:2px 0">Accepted by <b>${escapeHtml(person?.name ?? '—')}</b>${person?.code ? ` (${escapeHtml(person.code)})` : ''} on ${escapeHtml(when)}, ${escapeHtml(how)}${phone ? `, confirmed with a code sent to ${escapeHtml(phone)}` : ''}.</p>`
      + `<p style="margin:2px 0">Version ${escapeHtml(acceptance.version)} · language ${escapeHtml(acceptance.language)}</p>`
      + (purposes.length ? `<p style="margin:2px 0">You agreed that Laboura may: ${escapeHtml(purposes.join(', '))}.</p>` : '')
      + `</div>`;
    return { html: header + acceptance.text.html, title };
  }
}
