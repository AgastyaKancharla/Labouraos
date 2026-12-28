import { useT } from '../../../i18n/I18nProvider';
import { useExtraNumbers, AddNumberButton, type ExtraNumberSubject } from '../ExtraNumbers';
import { SearchSelect } from '../../../components/fields/SearchSelect';

export interface NumberOption {
  key: string;
  label: string;
}

/** "goes to: WhatsApp number …1234": the saved numbers of THIS record only; there is nowhere to type one. */
export function ToNumberPicker({ options, value, onChange, subjectType, subjectId, onSaved }: {
  options: NumberOption[];
  value: string;
  onChange: (key: string) => void;
  subjectType: ExtraNumberSubject;
  subjectId: string;
  onSaved: () => void;
}) {
  const t = useT();
  const only = options.length === 1 ? options[0] : null;
  return (
    <div className="sub" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }} data-testid="pay-link-to">
      <span>{t('pl.goesTo')}</span>
      {only ? (
        <span>{only.label}</span>
      ) : (
        <SearchSelect className="input" style={{ width: 'auto' }} aria-label={t('pl.goesTo')} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </SearchSelect>
      )}
      <AddNumberButton subjectType={subjectType} subjectId={subjectId} label={t('pl.addNumber')} onSaved={onSaved} />
    </div>
  );
}

/**
 * Someone else pays: the payer's number must already be saved as an extra number on the record. `value` is the 10
 * digits of the picked one ('' while none is picked, or when this login sees only masked numbers).
 */
export function PayerNumberPicker({ subjectId, value, onChange }: { subjectId: string; value: string; onChange: (digits: string) => void }) {
  const t = useT();
  const saved = useExtraNumbers('job_seeker', subjectId);
  const numbers = (saved.data?.numbers ?? []).map((n) => ({ ...n, digits: n.phone.replace(/\D/g, '') })).filter((n) => n.digits.length >= 10);
  return (
    <div style={{ display: 'grid', gap: 6 }} data-testid="payer-number">
      {saved.data && numbers.length === 0 && <p className="sub">{t('pl.payer.none')}</p>}
      {numbers.length > 0 && (
        <label className="reg-label" style={{ display: 'grid', gap: 4 }}>
          {t('pl.payer.pick')}
          <SearchSelect className="input" value={value} onChange={(e) => onChange(e.target.value)}>
            <option value="">—</option>
            {numbers.map((n) => <option key={n.id} value={n.digits.slice(-10)}>{n.name} …{n.phoneLast4}</option>)}
          </SearchSelect>
        </label>
      )}
      <AddNumberButton subjectType="job_seeker" subjectId={subjectId} label={t('pl.addNumber')} onSaved={() => undefined} />
    </div>
  );
}
