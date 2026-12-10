import { PrismaService } from '../../common/prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import { CALENDAR_REACH_DAYS, DueCalendar, addCalendarDays, istDate } from './staff-checklist';

/** How far back the holiday list is read (the onboarding window). */
const LOOK_BACK_DAYS = 90;

/**
 * The working-day calendar the due dates use: the weekly days off in Settings and the holiday dates around today.
 * Shared by HR's checklist timers and the final settlement's 2-working-day due date.
 */
export async function loadDueCalendar(prisma: PrismaService, pricing: PricingService, now: Date): Promise<DueCalendar> {
  const policy = await pricing.current();
  const from = addCalendarDays(istDate(now), -LOOK_BACK_DAYS);
  const to = addCalendarDays(istDate(now), CALENDAR_REACH_DAYS + 366);
  const holidays = await prisma.holiday.findMany({ where: { date: { gte: from, lte: to } }, select: { date: true } });
  return { weeklyOffDays: policy.weeklyOffDays, holidays: new Set(holidays.map((h) => h.date.toISOString().slice(0, 10))) };
}
