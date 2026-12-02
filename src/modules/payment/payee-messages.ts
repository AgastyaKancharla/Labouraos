import type { PrismaService } from '../../common/prisma/prisma.service';
import type { MessagingService } from '../message/messaging.service';

/**
 * 3 Dec 2026 (deep check items 27 and 35): money Laboura pays someone is told on
 * WhatsApp (SMS as backup), not only in the app.
 * - refund approved → refund_approved; refund paid → refund_paid (job seeker or business)
 * - referral payout paid → referral_payout_paid (partner)
 * - joining reward paid → joining_reward_paid (job seeker)
 * - a referred person joins (payout created) → referral_lead_joined (partner)
 * A failed message never undoes the payment: the caller logs and moves on.
 */
export type PayeeStage = 'approved' | 'paid' | 'created';

export function rupeesForMessage(paise: number): string {
  const rupees = paise / 100;
  return rupees.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2, maximumFractionDigits: 2 });
}

function first(name: string | null | undefined): string {
  return name?.trim().split(/\s+/)[0] ?? '';
}

export async function tellPayee(prisma: PrismaService, messaging: MessagingService, paymentId: string, stage: PayeeStage): Promise<void> {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    select: {
      id: true, type: true, amount: true, subjectType: true, subjectId: true,
      jobSeekerId: true, businessId: true, referralId: true, placementId: true,
      jobSeeker: { select: { id: true, code: true, name: true } },
      referral: { select: { id: true, name: true } },
      placement: { select: { businessId: true } },
    },
  });
  if (!payment) return;
  const amount = rupeesForMessage(payment.amount);
  // Informational: never counts as "we tried to reach him" (the no-pickup rule).
  const related = { relatedType: 'payment', relatedId: payment.id, contactAttempt: false };

  if (payment.type === 'refund' && (stage === 'approved' || stage === 'paid')) {
    const template = stage === 'approved' ? 'refund_approved' : 'refund_paid';
    const seekerId = payment.jobSeekerId ?? (payment.subjectType === 'job_seeker' ? payment.subjectId : null);
    if (seekerId) {
      const seeker = payment.jobSeeker ?? (await prisma.jobSeeker.findUnique({ where: { id: seekerId }, select: { id: true, code: true, name: true } }));
      if (!seeker) return;
      await messaging.sendPreferWhatsApp({ template, subjectType: 'job_seeker', subjectId: seeker.id, ...related, variables: { firstName: first(seeker.name), amount, code: seeker.code ?? '' } });
      return;
    }
    const businessId = payment.businessId ?? payment.placement?.businessId ?? (payment.subjectType === 'business' ? payment.subjectId : null);
    if (!businessId) return;
    const business = await prisma.business.findUnique({ where: { id: businessId }, select: { code: true, name: true, ownerName: true } });
    if (!business) return;
    await messaging.sendPreferWhatsApp({ template, subjectType: 'business', subjectId: businessId, ...related, variables: { firstName: first(business.ownerName || business.name), amount, code: business.code ?? '' } });
    return;
  }

  if (payment.type === 'referral_payout' && (stage === 'paid' || stage === 'created')) {
    const referralId = payment.referralId ?? (payment.subjectType === 'referral' ? payment.subjectId : null);
    if (!referralId) return;
    const partner = payment.referral ?? (await prisma.referral.findUnique({ where: { id: referralId }, select: { id: true, name: true } }));
    if (!partner) return;
    const lead = payment.jobSeeker?.name ?? null;
    await messaging.sendPreferWhatsApp({
      template: stage === 'created' ? 'referral_lead_joined' : 'referral_payout_paid',
      subjectType: 'referral', subjectId: referralId, ...related,
      variables: { firstName: first(partner.name), leadFirstName: first(lead), amount },
    });
    return;
  }

  if (payment.type === 'joining_reward' && stage === 'paid') {
    const seekerId = payment.jobSeekerId ?? (payment.subjectType === 'job_seeker' ? payment.subjectId : null);
    if (!seekerId) return;
    const seeker = payment.jobSeeker ?? (await prisma.jobSeeker.findUnique({ where: { id: seekerId }, select: { id: true, code: true, name: true } }));
    if (!seeker) return;
    await messaging.sendPreferWhatsApp({ template: 'joining_reward_paid', subjectType: 'job_seeker', subjectId: seeker.id, ...related, variables: { firstName: first(seeker.name), amount } });
  }
}
