import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CHECKLIST_ROLES } from '../hr/joining-checklist';

export interface HrActor {
  id: string;
  role: string;
}

/** One person HR may write letters for: everyone with a joining file. The CEO's own record is not HR's (plan 4.3). */
export async function findHrPerson(prisma: PrismaService, staffId: string) {
  const staff = await prisma.staff.findUnique({
    where: { id: staffId },
    select: {
      id: true,
      code: true,
      name: true,
      role: true,
      status: true,
      joinedOn: true,
      teamLead: { select: { name: true } },
      reportsTo: { select: { name: true } },
    },
  });
  if (!staff || !(CHECKLIST_ROLES as readonly string[]).includes(staff.role)) throw new NotFoundException('Staff member not found');
  return staff;
}
