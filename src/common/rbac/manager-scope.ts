import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ReportingScopeService } from '../../modules/staff/reporting-scope.service';
import { RecordWheres, scopeWheres } from '../../modules/ceo-portal/record-scope';

/**
 * A Manager's own records (AGENTS.md §7, Master Guide rev 182): "A Manager
 * reads only their own teams' records, plus records with no owner yet". The
 * owners are those of own-team.ts and the filters those of the Manager's
 * pipeline (record-scope.ts scopeWheres), so the shared routes (GET
 * /job-seekers/:id, /businesses, /search, /calls …) answer a Manager exactly
 * what /manager/* does: his reporting tree (deactivated people included, a
 * leaver's records stay his teams') and records with no owner. Another tree's
 * record is 404, as on the Manager's own profiles.
 */
export async function managerTreeIds(prisma: PrismaService, managerId: string): Promise<string[]> {
  const under = await new ReportingScopeService(prisma).peopleUnder(managerId);
  return [managerId, ...under.filter((id) => id !== managerId)];
}

/**
 * One filter per kind of record: what a Manager may read and act on (his
 * tree's records and unowned ones). A customer-app sign-up has no registering
 * agent; once its SignupTracker is given to an agent it is that agent's, as on
 * /manager/* (record-section-scope.ts loadOwnership): his tree's when the agent
 * is in it, and no longer "unowned" when the agent is in another tree.
 */
export async function managerRecordWheres(prisma: PrismaService, managerId: string): Promise<RecordWheres> {
  const staffIds = await managerTreeIds(prisma, managerId);
  const trackers = await prisma.signupTracker.findMany({
    where: { subjectType: { in: ['job_seeker', 'referral'] }, subjectId: { not: null }, assignedStaffId: { not: null } },
    select: { subjectType: true, subjectId: true, assignedStaffId: true },
  });
  const given = (type: string, mine: boolean) => [
    ...new Set(trackers.filter((t) => t.subjectType === type && staffIds.includes(t.assignedStaffId!) === mine).map((t) => t.subjectId!)),
  ];
  const person = (type: string) => {
    const mine = given(type, true);
    const elsewhere = given(type, false);
    return {
      OR: [
        { registeredByStaffId: { in: staffIds } },
        { assignedStaffId: { in: staffIds } },
        ...(mine.length ? [{ id: { in: mine } }] : []),
        { registeredByStaffId: null, assignedStaffId: null, ...(elsewhere.length ? { id: { notIn: elsewhere } } : {}) },
      ],
    };
  };
  const base = scopeWheres({ staffIds });
  const seeker = person('job_seeker') as Prisma.JobSeekerWhereInput;
  return {
    ...base,
    seeker,
    referral: person('referral') as Prisma.ReferralWhereInput,
    interview: { OR: [{ business: base.business }, { jobSeeker: seeker }] },
    placement: { OR: [{ business: base.business }, { jobSeeker: seeker }] },
  };
}

export type ManagerRecordKind = 'job_seeker' | 'job_seeker_hit' | 'referral' | 'business' | 'vacancy' | 'placement';

/** True when the record (id or code) is one of the Manager's (managerRecordWheres); unknown records are false. */
export async function managerSeesRecord(prisma: PrismaService, w: RecordWheres, kind: ManagerRecordKind, ref: string): Promise<boolean> {
  const named = { OR: [{ id: ref }, { code: ref }] };
  switch (kind) {
    case 'job_seeker':
      return (await prisma.jobSeeker.count({ where: { AND: [named, w.seeker] } })) > 0;
    case 'job_seeker_hit': {
      const hit = await prisma.jobSeekerHit.findUnique({ where: { id: ref }, select: { jobSeekerId: true } });
      return Boolean(hit) && (await prisma.jobSeeker.count({ where: { AND: [{ id: hit!.jobSeekerId }, w.seeker] } })) > 0;
    }
    case 'referral':
      return (await prisma.referral.count({ where: { AND: [named, w.referral] } })) > 0;
    case 'business':
      return (await prisma.business.count({ where: { AND: [named, w.business] } })) > 0;
    case 'vacancy':
      return (await prisma.vacancy.count({ where: { AND: [named, w.vacancy] } })) > 0;
    case 'placement':
      return (await prisma.placement.count({ where: { AND: [named, w.placement] } })) > 0;
    default:
      return false;
  }
}

export const HIDDEN_PERCENT_TEXT = '(hidden) %';

/**
 * Pricing terms in a signed copy shown to a Manager (owner decision 4 Dec
 * 2026: no fee percentages for a Manager, as no rupees): every "15%",
 * "15 %" or "12.5%" in the text becomes "(hidden) %". Only text between tags
 * changes; tags, attributes and <style> blocks are left as they are.
 */
export function hidePercentInHtml(html: string): string {
  let inStyle = false;
  return html
    .split(/(<[^>]*>)/)
    .map((part) => {
      if (part.startsWith('<')) {
        if (/^<style[\s>]/i.test(part)) inStyle = true;
        else if (/^<\/style\s*>/i.test(part)) inStyle = false;
        return part;
      }
      return inStyle ? part : part.replace(/\b\d+(?:\.\d+)?\s?%/g, HIDDEN_PERCENT_TEXT);
    })
    .join('');
}

/** A call a Manager may open: made by someone in his tree, or by nobody (no owner yet). */
export function managerCallWhere(treeIds: string[]): Prisma.CallRecordWhereInput {
  return { OR: [{ staffId: { in: treeIds } }, { staffId: null }] };
}
