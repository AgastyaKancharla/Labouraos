import { useQuery } from '@tanstack/react-query';
import { SelectField } from '../../../components/fields';
import { api } from '../../../lib/api/client';
import { notSignedInSuffix, type HrPeopleResponse } from './people';
import { staffRoleLabel } from '../../../lib/format/staffRole';

/** Choose one person from GET /hr/people (everyone with a joining file, new joiners who have not signed in yet and people who have left included, because letters are still issued to former staff; never the CEO's own record). Screens that must not offer someone who left filter with `pickablePeople` themselves. `roles` narrows the list to those roles. */
export function PersonPicker({ value, onChange, label = 'Person', roles }: { value: string; onChange: (id: string) => void; label?: string; roles?: readonly string[] }) {
  const query = useQuery({ queryKey: ['hr', 'people', 'picker'], queryFn: () => api.get<HrPeopleResponse>('/hr/people') });
  return (
    <SelectField
      label={label}
      value={value}
      onChange={onChange}
      placeholder={query.isPending ? 'Loading…' : 'Choose a person'}
      options={(query.data?.rows ?? []).filter((r) => !roles || roles.includes(r.role)).map((r) => ({ value: r.id, label: `${r.name} · ${r.code} · ${staffRoleLabel(r.role)}${notSignedInSuffix(r)}` }))}
    />
  );
}
