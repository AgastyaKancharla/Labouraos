import { Redirect, useLocalSearchParams } from 'expo-router';
import { routes } from '@/navigation/routes';

/**
 * 16 Dec 2026: visit steps 5 to 7 are one screen now. The old paths (/visit/agreement, /visit/vacancies,
 * /visit/done) still open, and send the person to the owner's link with the same businessId and visitId,
 * so an old link, a notification or a queued draft does not break.
 */
export default function RedirectToOwnerLink() {
  const params = useLocalSearchParams<Record<string, string>>();
  return <Redirect href={{ pathname: routes.visitOwnerLink, params }} />;
}
