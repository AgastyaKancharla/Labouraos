import { AccountScreen } from './accountParts';

/** The business's Account page, connected: the real name, mobile number and Business ID; Edit my details, My payments, Alerts, Help, Privacy, Delete my account; Log out. */
export default function LiveB7Account() {
  return <AccountScreen kind="business" title="Account" testID="b7-account" />;
}
