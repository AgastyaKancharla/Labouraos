import { Link } from 'react-router-dom';
import { Card } from '../../../components/Card';
import { TopBar } from '../../../components/TopBar';
import { useScreenPath } from '../../../portals/PortalContext';

/**
 * Records (Team Lead redesign, owner 21 Dec 2026): one menu item for the team's record lists. The lists themselves
 * are unchanged (own team and "not assigned", no rupees).
 */
const LISTS: Array<{ screen: string; title: string; text: string }> = [
  { screen: 'JobSeekers', title: 'Job seekers', text: 'Everyone your team registered, and where each one is.' },
  { screen: 'C-Businesses', title: 'Businesses', text: 'Your team’s businesses and what each owner has done.' },
  { screen: 'CA-Vacancies', title: 'Vacancies', text: 'Open now, and all vacancies.' },
  { screen: 'CA-Matches', title: 'Matches', text: 'Who fits which vacancy.' },
  { screen: 'C-Interviews', title: 'Interviews', text: 'Booked, done and waiting for a result.' },
  { screen: 'C-Placements', title: 'Placements', text: 'People placed and their guarantee days.' },
  { screen: 'C-Referrals', title: 'Referral partners', text: 'Partners and the people they sent.' },
  { screen: 'T-AppSignups', title: 'App sign-ups', text: 'People who started in the Laboura app and stopped.' },
  { screen: 'App-Chats', title: 'App chats', text: 'What people write on the Contact page of the Laboura app.' },
  { screen: 'App-SignInHelp', title: 'App sign-in help', text: 'Join a call record to the app, or let a person set a new PIN.' },
  { screen: 'T-MissedCalls', title: 'Missed calls', text: 'Every missed call, who holds it and how long it has waited.' },
];

export default function TeamLeadRecords() {
  const to = useScreenPath();
  return (
    <div className="lb-page">
      <TopBar title="Records" subtitle="Your team’s lists. Search (top right) finds one person or business quickly." />
      <div className="tl-cards">
        {LISTS.map((item) => (
          <Card key={item.screen} title={item.title}>
            <p className="tl-sub">{item.text}</p>
            <Link className="tl-link" to={to(item.screen)}>
              Open {item.title.toLowerCase()}
            </Link>
          </Card>
        ))}
      </div>
    </div>
  );
}
