import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { nextOfficeOpenAt } from '../../common/office-hours';

type Client = PrismaService | Prisma.TransactionClient;

/** The one call staff make when the Laboura app could not pass a business's shop by itself (docs/customer-app-api.md §27). */
export const SHOP_CHECK_TASK_KIND = 'app_shop_check';

export type ShopCheckReason = 'too_far' | 'no_location' | 'no_place' | 'same_shop' | 'no_proof';

const WHY: Record<ShopCheckReason, string> = {
  too_far: 'the photo was not taken near the Google Maps place the owner picked',
  no_location: 'the phone did not give its location with the photo',
  no_place: 'there is no Google Maps place for this shop (it can be a home)',
  no_proof: 'the owner has no licence number or paper to show',
  same_shop: 'another business already has this shop',
};

/** Opens the call, due when the office is open. One open task per business: a second reason only changes its note. */
export async function openShopCheckTask(
  prisma: Client,
  ids: IdService,
  input: { businessId: string; assignedStaffId: string | null; reason: ShopCheckReason; sameAs?: string[]; now: Date },
): Promise<void> {
  // Codes only: no name and no phone number.
  const notes = `Shop check in the app: ${WHY[input.reason]}${input.sameAs?.length ? ` (${input.sameAs.slice(0, 3).join(', ')})` : ''}. Call the owner, ask about the shop and look at the photo on the business page. The owner cannot pay for an interview before this.`;
  const open = await prisma.followUpTask.findFirst({ where: { kind: SHOP_CHECK_TASK_KIND, subjectType: 'business', subjectId: input.businessId, status: 'pending' }, select: { id: true } });
  if (open) {
    await prisma.followUpTask.update({ where: { id: open.id }, data: { notes } });
    return;
  }
  const code = await ids.generateCode('follow_up_task');
  await prisma.followUpTask.create({
    data: {
      code, kind: SHOP_CHECK_TASK_KIND, subjectType: 'business', subjectId: input.businessId, relatedType: 'business', relatedId: input.businessId,
      dueAt: nextOfficeOpenAt(input.now), assignedStaffId: input.assignedStaffId, notes,
    },
  });
}

/** What staff decided on the call. The owner and the job seekers he matched with are told by AppShopCheckService. */
export async function settleShopCheck(prisma: Client, businessId: string, answer: string, staffId: string, now: Date): Promise<void> {
  if (answer !== 'shop_ok' && answer !== 'shop_not_ok') return;
  await prisma.business.update({
    where: { id: businessId },
    data: { appCheckStatus: answer === 'shop_ok' ? 'passed' : 'failed', appCheckedAt: now, appCheckedByStaffId: staffId },
  });
}
