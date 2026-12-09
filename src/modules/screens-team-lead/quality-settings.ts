import { PrismaService } from '../../common/prisma/prisma.service';
import { QualitySettings, qualitySettingsFrom } from './quality';

/**
 * The quality settings in force at `now` (CEO settings, `PricingPolicy.quality*`; null or missing = the defaults in
 * quality.ts). Read live on every request, so a change applies at once to open windows (plan 4.1 G).
 */
export async function loadQualitySettings(prisma: PrismaService, now: Date): Promise<QualitySettings> {
  const policy = await prisma.pricingPolicy.findFirst({
    where: { effectiveFrom: { lte: now } },
    orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
    select: { qualityReviewFlagHours: true, qualityThreadOpenDays: true, qualityTlAuditsPerAgentWeek: true, qualityAuditorAuditsPerAgentWeek: true, qualityManagerAuditsPerAgentMonth: true },
  });
  return qualitySettingsFrom(policy);
}
