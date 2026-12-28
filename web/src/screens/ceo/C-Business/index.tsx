import { useParams } from 'react-router-dom';
import { usePortal } from '../../../portals/PortalContext';
import { BusinessProfile } from '../../shared/profiles/business/BusinessProfile';
import LegacyBusiness from './LegacyBusiness';

/**
 * C-Business. The CEO console draws the one-page profile (owner, 28 Dec 2026), the same one the call agent sees.
 * The Manager and Team Lead consoles keep the page they had until their turn.
 */
export default function CBusiness() {
  const { id = '' } = useParams();
  return usePortal().key === 'ceo' ? <BusinessProfile id={id} /> : <LegacyBusiness />;
}
