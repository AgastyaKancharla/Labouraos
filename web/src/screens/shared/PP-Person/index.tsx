import { useParams } from 'react-router-dom';
import { PersonPageView } from '../person-page/PersonPage';

/** The Person page (owner, 23 Dec 2026): everything about one job seeker in one place, with a timeline. */
export default function PPPerson() {
  const { id = '' } = useParams();
  return <PersonPageView target={{ kind: 'job_seeker', id }} />;
}
