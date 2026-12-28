import { Logger } from '@nestjs/common';
import type { PrismaService } from '../../common/prisma/prisma.service';
import { teleCmiLiveShape } from './telecmi';

/**
 * The last 200 live events TeleCMI sent, as shapes only (teleCmiLiveShape: no number, no payload), with what was done with
 * each, so the owner can see on the live system what really arrives. Writing and trimming never throw.
 */
export const LIVE_EVENT_SHAPES_KEPT = 200;
const logger = new Logger('LiveEventShapes');

export async function keepLiveEventShape(prisma: PrismaService, payload: Record<string, unknown>, result: string): Promise<void> {
  try {
    // A reason can repeat a word TeleCMI sent: long digit runs are blanked.
    const shape = teleCmiLiveShape(payload);
    await prisma.teleCmiLiveEventShape.create({
      data: {
        keys: shape.keys,
        type: shape.type,
        statusWord: shape.statusWord,
        direction: shape.direction,
        leg: shape.leg,
        hasTeam: shape.hasTeam,
        callerPresent: shape.callerPresent,
        agentField: shape.agentField,
        agentId: shape.agentId,
        appIdMatch: shape.appIdMatch,
        result: result.replace(/\d{3,}/g, '#').slice(0, 80),
      },
    });
    const old = await prisma.teleCmiLiveEventShape.findMany({ orderBy: { createdAt: 'desc' }, skip: LIVE_EVENT_SHAPES_KEPT, select: { id: true } });
    if (old.length) await prisma.teleCmiLiveEventShape.deleteMany({ where: { id: { in: old.map((r) => r.id) } } });
  } catch (error) {
    logger.warn(`Live event shape not kept: ${error instanceof Error ? error.message : 'unknown error'}`);
  }
}

export function listLiveEventShapes(prisma: PrismaService) {
  return prisma.teleCmiLiveEventShape.findMany({ orderBy: { createdAt: 'desc' }, take: LIVE_EVENT_SHAPES_KEPT });
}
