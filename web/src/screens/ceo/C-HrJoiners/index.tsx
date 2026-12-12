import { TopBar } from '../../../components/TopBar';
import { JoinersBoard } from '../../hr/_kit/JoinersBoard';

/** C-HrJoiners: the CEO uses the same "Add a joiner" form as HR, sees who made each joiner, can change the pay, turn a request down, and look at new logins. */
export default function CHrJoiners() {
  return (
    <div className="lb-page">
      <TopBar eyebrow="CEO" title="New joiners" subtitle="HR adds joiners and makes their logins; nothing waits for you. You can add one yourself, change the pay until the login is made, and see every new login below." showSearch={false} />
      <JoinersBoard canTurnDown showNewLogins />
    </div>
  );
}
