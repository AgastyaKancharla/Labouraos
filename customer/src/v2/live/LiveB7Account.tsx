import { AccountScreen } from './accountParts';

/** The business's Account page, connected: the real name, mobile number and Business ID; Alerts, Help, Privacy, Delete my account; Log out. */
export default function LiveB7Account() {
  return <AccountScreen kind="business" title="Account" testID="b7-account" />;
}
