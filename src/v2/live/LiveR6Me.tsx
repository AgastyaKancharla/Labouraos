import { AccountScreen } from './accountParts';

/** The partner's Me page, connected: the real name, mobile number and partner code; Edit my details, Payouts, Alerts, Help, Privacy, Delete my account; Log out. */
export default function LiveR6Me() {
  return <AccountScreen kind="referral_partner" title="Me" testID="r6-me" />;
}
