import type { ComponentType } from 'react';
import type { V2Route } from './artboards';
import B1Register from './screens/B1Register';
import B2Home from './screens/B2Home';
import B3People from './screens/B3People';
import B4Candidate from './screens/B4Candidate';
import B5Hiring from './screens/B5Hiring';
import B6Staff from './screens/B6Staff';
import B7Account from './screens/B7Account';
import B8Setup from './screens/B8Setup';
import J0Details from './screens/J0Details';
import J1Register from './screens/J1Register';
import J2Home from './screens/J2Home';
import J2fSalaryNudge from './screens/J2fSalaryNudge';
import J3Jobs from './screens/J3Jobs';
import J4Job from './screens/J4Job';
import J5Requests from './screens/J5Requests';
import J6Interview from './screens/J6Interview';
import J7MyJobs from './screens/J7MyJobs';
import J8Me from './screens/J8Me';
import J9Verify from './screens/J9Verify';
import J9jOtherID from './screens/J9jOtherID';
import P1Pay from './screens/P1Pay';
import Q1Payment from './screens/Q1Payment';
import Q2Problems from './screens/Q2Problems';
import Q3InterviewIssues from './screens/Q3InterviewIssues';
import Q4Appeal from './screens/Q4Appeal';
import Q6Vacancy from './screens/Q6Vacancy';
import R1Register from './screens/R1Register';
import R2Home from './screens/R2Home';
import R3Refer from './screens/R3Refer';
import R4Payouts from './screens/R4Payouts';
import R5Ready from './screens/R5Ready';
import R6Me from './screens/R6Me';
import S1Welcome from './screens/S1Welcome';
import S2Login from './screens/S2Login';
import X1Alerts from './screens/X1Alerts';
import X2Help from './screens/X2Help';
import X3Delete from './screens/X3Delete';
import X4Privacy from './screens/X4Privacy';
import X5Chat from './screens/X5Chat';

/** Every remade screen by its name (the names in `V2_SCREENS`). The address `/v2/<name>` draws it. */
export const V2_REGISTRY: Record<V2Route, ComponentType> = {
  S1Welcome,
  S2Login,
  X1Alerts,
  X2Help,
  Q1Payment,
  Q2Problems,
  Q3InterviewIssues,
  Q4Appeal,
  Q6Vacancy,
  J0Details,
  J1Register,
  J9Verify,
  J9jOtherID,
  J2Home,
  J2fSalaryNudge,
  J3Jobs,
  J4Job,
  J5Requests,
  J6Interview,
  J7MyJobs,
  J8Me,
  P1Pay,
  B1Register,
  B8Setup,
  B2Home,
  B3People,
  B4Candidate,
  B5Hiring,
  B6Staff,
  B7Account,
  R1Register,
  R5Ready,
  R2Home,
  R3Refer,
  R4Payouts,
  R6Me,
  X3Delete,
  X4Privacy,
  X5Chat,
};

export function isV2Route(name: unknown): name is V2Route {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(V2_REGISTRY, name);
}
