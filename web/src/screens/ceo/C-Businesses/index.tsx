import { usePortal } from '../../../portals/PortalContext';
import { BusinessesList } from '../../shared/lists/BusinessesList';
import Legacy from './LegacyBusinesses';

/**
 * Businesses. The CEO console draws the new list (owner, 28 Dec 2026), the same one the call agent sees of their own.
 * The Manager and Team Lead consoles keep the list they had until their turn.
 */
export default function CBusinessesScreen() {
  return usePortal().key === 'ceo' ? <BusinessesList /> : <Legacy />;
}
