import { SelectField, TextField } from '../../../components/fields';
import { useT } from '../../../i18n/I18nProvider';
import { BUSINESS_TYPE_GROUPS, businessTypeLabel, OTHER_BUSINESS_TYPE } from './businessTypes';

/**
 * Type of business (Master Guide rev 207–208, 22 Nov). Owner, 18 Dec 2026: "one is search bar, below to that … both
 * doesn't connect each other" — now ONE box like every other long list: click it, the whole list drops down; type
 * ("hospital") and it narrows to the matching types only (the sector words no longer match, so "hospital" never offers
 * "Hotel / lodge"). A type not on the list is added as Other with the typed words; the Other box below keeps them
 * editable. An older value on a draft still shows by its name.
 */
export function BusinessTypeField({
  value,
  onChange,
  other,
  onOther,
  error,
  otherError,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  other: string;
  onOther: (value: string) => void;
  error?: string;
  otherError?: string;
  label: string;
}) {
  const t = useT();
  const known = BUSINESS_TYPE_GROUPS.some((g) => g.types.some((ty) => ty.value === value));
  const options = [
    ...(value && !known && value !== OTHER_BUSINESS_TYPE ? [{ value, label: businessTypeLabel(value) }] : []),
    ...BUSINESS_TYPE_GROUPS.flatMap((g) => g.types.map((ty) => ({ value: ty.value, label: ty.label }))),
  ];
  return (
    <>
      <SelectField
        label={label}
        required
        value={value}
        onChange={(v) => onChange(v)}
        options={options}
        error={error}
        searchable
        otherValue={OTHER_BUSINESS_TYPE}
        otherText={other}
        onOtherText={(text) => {
          onChange(OTHER_BUSINESS_TYPE);
          onOther(text.slice(0, 80));
        }}
        otherLabel={(text) => t('form.select.addBusinessType', { text })}
      />
      {value === OTHER_BUSINESS_TYPE ? (
        <TextField label={t('reg.btype.otherLabel')} required value={other} onChange={onOther} maxLength={80} error={otherError} />
      ) : null}
    </>
  );
}
