import { useSearchParams } from 'react-router-dom';
import { PersonPageView } from '../person-page/PersonPage';

/** A number nobody has registered (a caller, a chat), with its timeline. The number comes in the address as ?phone=. */
export default function PPPhone() {
  const [params] = useSearchParams();
  return <PersonPageView target={{ kind: 'phone', phone: params.get('phone') ?? '' }} />;
}
