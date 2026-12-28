import { useQuery } from '@tanstack/react-query';
import { Button, ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { useScreenPath } from '../../../portals/PortalContext';
import { BusinessPayLinks } from '../../shared/PayLinks/BusinessPayLinks';

/** The fields of GET /businesses/:id/first-hire this screen reads. */
interface FirstHireStatus {
  required: boolean;
  agreementSigned: boolean;
  upfrontDue: boolean;
  paid: boolean;
}

interface Props {
  vacancy: { id: string; code: string; status?: string; belowLegalMinimum?: boolean };
  businessId?: string;
  businessName: string;
  trade: string;
  headcount: string;
  canShowCandidates: boolean;
  onAddAnother?: () => void;
  onClose?: () => void;
}

/**
 * The vacancy is saved and the server did not ask for the owner's confirmation: one green line, and at most one pending
 * line with its button. The Team Lead's check first, then the signature, then the first hire fee. When the business's
 * status cannot be read, only "verified or not" is said, as before.
 */
export function SavedVacancy({ vacancy, businessId, businessName, trade, headcount, canShowCandidates, onAddAnother, onClose }: Props) {
  const t = useT();
  const screenPath = useScreenPath();
  const waitsForCheck = vacancy.status === 'pending_tl_check';
  const firstHire = useQuery({
    queryKey: ['businesses', businessId, 'first-hire-status'],
    queryFn: () => api.get<FirstHireStatus>(`/businesses/${encodeURIComponent(businessId!)}/first-hire`),
    enabled: Boolean(businessId) && !waitsForCheck,
    retry: false,
  });
  const fits = useQuery({
    queryKey: ['matches', 'vacancy', vacancy.id, 'fits'],
    queryFn: () => api.get<{ total: number; people: { bookable: boolean }[] }>(`/matches/vacancies/${encodeURIComponent(vacancy.id)}/job-seekers`),
    retry: false,
  });
  const status = firstHire.data;
  const pending = waitsForCheck
    ? 'check'
    : firstHire.isLoading
      ? null
      : status && !status.agreementSigned && !canShowCandidates
        ? 'sign'
        : status && status.required && status.upfrontDue && !status.paid
          ? 'pay'
          : canShowCandidates
            ? null
            : 'verify';
  const line = { code: vacancy.code, trade, count: headcount || '1' };
  return (
    <div className="reg" data-testid="vacancy-saved">
      <TopBar icon="vacancies" iconTone="gold" title={t('vac.saved.title')} />
      <Card>
        <div className="ok" role="status">
          <strong>{t(waitsForCheck ? 'vac.saved.checkLine' : 'vac.saved.openLine', line)}</strong>
          {businessName ? ` · ${businessName}` : ''}
          {fits.data && <div>{t('vac.saved.fits', { total: fits.data.total, ready: fits.data.people.filter((p) => p.bookable).length })}</div>}
        </div>
        {pending && (
          <div data-testid={`vacancy-pending-${pending}`}>
            <p className="warn" role="status">
              {t(pending === 'check' ? 'vac.saved.waitsForCheck' : pending === 'verify' ? 'vac.saved.openWaitVerify' : `vac.saved.${pending}`)}
            </p>
            {(pending === 'sign' || pending === 'pay') && businessId && <BusinessPayLinks businessId={businessId} only={[pending === 'sign' ? 'agreement' : 'firstHire']} />}
          </div>
        )}
        {vacancy.belowLegalMinimum && <p className="muted">{t('vac.saved.belowMinimum')}</p>}
        <div className="reg-actions" style={{ marginTop: 14 }}>
          {!onClose && (
            <ButtonLink variant="primary" to={screenPath('CA-Matches')}>
              {t('vac.saved.openMatches')}
            </ButtonLink>
          )}
          {onAddAnother && (
            <Button variant="secondary" onClick={onAddAnother}>
              {t('vac.saved.addAnother')}
            </Button>
          )}
          {onClose && <Button variant="primary" onClick={onClose}>{t('wa.regPanel.closeBtn')}</Button>}
        </div>
      </Card>
    </div>
  );
}
