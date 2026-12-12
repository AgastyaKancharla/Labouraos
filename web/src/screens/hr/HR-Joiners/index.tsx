import { TopBar } from '../../../components/TopBar';
import { JoinersBoard } from '../_kit/JoinersBoard';

/**
 * HR-Joiners ("Add a joiner"): HR saves a joiner with the boss and the pay and makes the login here, in one go or later.
 * Nothing waits for the CEO. The temporary password is shown once, on this screen.
 */
export default function HrJoiners() {
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title="New joiners" subtitle="Add a joiner, set the pay and make the login. The CEO can see and change it afterwards." showSearch={false} />
      <JoinersBoard />
    </div>
  );
}
