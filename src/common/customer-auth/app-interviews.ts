import { APP_BUSINESS_CHECK_SWITCH, APP_FREE_JOB_SEEKERS_SWITCH, APP_INTERVIEWS_SWITCH, APP_JOBS_AND_PEOPLE_SWITCH } from '../runtime-switch/runtime-switch.keys';

type Switches = { isOn(key: string): Promise<boolean> } | null | undefined;

/** Paid interviews in the Laboura app: on only while the lists are on too. Anything unclear means off. */
export async function appInterviewsOn(switches: Switches): Promise<boolean> {
  if (!switches) return false;
  try {
    return (await switches.isOn(APP_JOBS_AND_PEOPLE_SWITCH)) && (await switches.isOn(APP_INTERVIEWS_SWITCH));
  } catch {
    return false;
  }
}

/** A new business is checked before it pays for an interview. Unclear means it is. */
export async function businessCheckNeeded(switches: Switches): Promise<boolean> {
  if (!switches) return true;
  return switches.isOn(APP_BUSINESS_CHECK_SWITCH).catch(() => true);
}

/** Job seekers pay nothing for these interviews. Unclear means the fee stands. */
export async function jobSeekersFree(switches: Switches): Promise<boolean> {
  if (!switches) return false;
  return switches.isOn(APP_FREE_JOB_SEEKERS_SWITCH).catch(() => false);
}
