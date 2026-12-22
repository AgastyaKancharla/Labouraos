import { useQuery } from '@tanstack/react-query';
import { SelectField } from '../../components/fields';
import { useT } from '../../i18n/I18nProvider';
import { api } from '../../lib/api/client';
import { usePortal } from '../../portals/PortalContext';

/**
 * "Who will handle this?" (owner, 21 Dec 2026). The CEO, a Manager and a Team Lead pick the agent who gets the credit
 * and the follow-up when they register a job seeker, a business, a referral partner or a vacancy. Saving is refused
 * until one is picked (the server also answers 400). An agent's own form shows nothing and sends nothing.
 */
export const SENIOR_PORTALS = ['ceo', 'manager', 'team-lead'];

/** True in the CEO, Manager and Team Lead portals. */
export function useIsSeniorPortal(): boolean {
  return SENIOR_PORTALS.includes(usePortal().key);
}

interface PickableAgent {
  id: string;
  code: string;
  name: string;
  role: 'call_agent' | 'field_agent';
}

export function usePickableAgents(enabled: boolean) {
  return useQuery({
    queryKey: ['register-for-agent', 'agents'],
    queryFn: () => api.get<{ rows: PickableAgent[] }>('/register-for-agent/agents'),
    enabled,
    staleTime: 60_000,
  });
}

interface PickerProps {
  value: string;
  onChange: (id: string) => void;
  error?: string;
  /** A business: the follow-up is a call agent, plus an optional field agent for the shop visit. */
  business?: boolean;
  fieldAgentId?: string;
  onFieldAgentChange?: (id: string) => void;
}

/** Shows nothing for an agent (their form is unchanged). */
export function HandledByPicker({ value, onChange, error, business, fieldAgentId = '', onFieldAgentChange }: PickerProps) {
  const t = useT();
  const senior = useIsSeniorPortal();
  const agents = usePickableAgents(senior);
  if (!senior) return null;
  const rows = agents.data?.rows ?? [];
  const word = (role: PickableAgent['role']) => t(role === 'call_agent' ? 'handled.role.call_agent' : 'handled.role.field_agent');
  const main = rows.filter((a) => !business || a.role === 'call_agent');
  const field = rows.filter((a) => a.role === 'field_agent');
  return (
    <div className="fg" data-testid="handled-by">
      <SelectField
        label={t('handled.label')}
        required
        value={value}
        onChange={onChange}
        placeholder={agents.isPending ? t('handled.loading') : t('handled.choose')}
        options={main.map((a) => ({ value: a.id, label: `${a.name} · ${word(a.role)}` }))}
        hint={agents.isError ? t('handled.failed') : agents.isSuccess && main.length === 0 ? t('handled.none') : t(business ? 'handled.hintBusiness' : 'handled.hint')}
        error={error}
      />
      {business && onFieldAgentChange && (
        <SelectField
          label={t('handled.fieldLabel')}
          value={fieldAgentId}
          onChange={onFieldAgentChange}
          placeholder={t('handled.fieldNone')}
          options={[{ value: '', label: t('handled.fieldNone') }, ...field.map((a) => ({ value: a.id, label: a.name }))]}
          hint={t('handled.fieldHint')}
        />
      )}
    </div>
  );
}
