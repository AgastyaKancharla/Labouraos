import { PrismaClient } from '@prisma/client';
import { assistedActivationsBy } from '../target/work-credit';

type Reader = Pick<PrismaClient, 'signupTracker' | 'jobSeeker' | 'staff' | 'placement'>;

/**
 * "Candidates activated" from app sign-ups (question 13, confirmed 14 Nov):
 * job seekers who signed up in the app, were helped by this call agent, and
 * whose 30 days started in the period (Master Guide rev 211, 25 Nov: the credit
 * counts when the ID check passes / the guarantee starts — paid AND ID passed —
 * not at payment; JobSeeker.guaranteeStartsAt). A sign-up counts as assisted only when the
 * tracker recorded the assigned agent's answered call (60 seconds or more)
 * between the assignment and the payment (SignupTrackerService.creditFor); a self-finished sign-up credits
 * nobody. A record this agent registered is already counted by the normal
 * rule and is not counted twice. Owner accounts have no targets (owner
 * decision 14 Nov): their assisted sign-ups stay in the lists, never here.
 */
export async function assistedActivations(prisma: Reader, staffId: string, from: Date, to: Date): Promise<number> {
  // 5 Dec 2026: one rule for the agent's target and every team total (work-credit.ts). Only app
  // sign-ups (no registering agent) count here; a job seeker an agent registered is counted once,
  // for the agent he belongs to.
  return (await assistedActivationsBy(prisma, [staffId], from, to)).get(staffId) ?? 0;
}
