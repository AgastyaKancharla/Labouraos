import { useScreenName } from '../../nav';
import { WelcomeBusiness, WelcomeSeeker } from './welcome';

/** S07, S07b, S07d. */
export default function S07() {
  const name = useScreenName();
  if (name === 'S07b-WelcomeBusiness') return <WelcomeBusiness />;
  return <WelcomeSeeker asking={name === 'S07d-NotMe'} />;
}
