import { useBellQuery } from '../portals/notifications';
import type { PortalKey } from '../portals';

/**
 * "TEST SITE" on every staff screen of the test setup, saying truly whether real
 * WhatsApp, SMS or calls go out (only to the safety list, or to anyone), so
 * nobody mistakes it for the live system or a real send for a test (Team Lead
 * browser test B17, 5 Dec). The server writes the words (src/common/test-site-notice.ts);
 * read from the bell answer, which every staff screen already loads; never on the live system.
 */
export function TestSiteStrip({ portal }: { portal: PortalKey }) {
  const { bell } = useBellQuery(portal);
  const notice = bell.data?.testSite;
  if (!notice || typeof notice !== 'object') return null;
  return (
    <div className={`lb-testsite lb-testsite--${notice.level}`} role="note" data-testid="test-site-strip">
      {notice.text}
    </div>
  );
}
