import { useParams } from 'react-router-dom';
import { PersonPageView } from '../person-page/PersonPage';

/** The Business page (owner, 23 Dec 2026): everything about one business in one place, with a timeline. */
export default function PPBusiness() {
  const { id = '' } = useParams();
  return <PersonPageView target={{ kind: 'business', id }} />;
}
