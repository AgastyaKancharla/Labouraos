import { useBellQuery } from '../portals/notifications';
import type { PortalKey } from '../portals';

/**
 * "TEST SITE" on every staff screen while the server runs with pretend vendors
 * (no real SMS, WhatsApp, payments or calls), so nobody mistakes it for the
 * live system (Team Lead browser test B17, 5 Dec). Read from the bell answer,
 * which every staff screen already loads; never shown on the live system.
 */
export function TestSiteStrip({ portal }: { portal: PortalKey }) {
  const { bell } = useBellQuery(portal);
  if (!bell.data?.testSite) return null;
  return (
    <div className="lb-testsite" role="note" data-testid="test-site-strip">
      <strong>TEST SITE</strong>
      <span>Pretend messages, payments and calls. Nothing here is real.</span>
    </div>
  );
}
