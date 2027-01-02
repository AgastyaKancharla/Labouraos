import { useState } from 'react';
import { ScrollView } from 'react-native';
import { say } from '../../data/core';
import { SIZES } from '../../data/forms';
import { useBusinessSignUp, useFormOptions } from '../../data/useRegister';
import { t } from '../../i18n';
import { go, useScreenName } from '../../nav';
import { useSignUpDraft } from '../../state/drafts';
import type { DotShape } from '../../images';
import { Btn, Chip, Field, Grid, Input, TileBtn, useFit, type IconName } from '../../ui';
import { Wiz } from './parts';

/** The design's kinds, by the server's own values. */
const KINDS: readonly { value: string; label: string; icon: IconName; shape: DotShape }[] = [
  { value: 'grocery_kirana', label: 'Grocery', icon: 'shop', shape: 'store' },
  { value: 'restaurant', label: 'Hotel or food', icon: 'food', shape: 'tray' },
  { value: 'office', label: 'Office or company', icon: 'bag', shape: 'laptop' },
  { value: 'factory', label: 'Factory', icon: 'factory', shape: 'factory' },
  { value: 'salon', label: 'Salon or spa', icon: 'scissors', shape: 'scissors' },
];
const MORE: readonly [value: string, label: string][] = [
  ['hospital', 'Hospital'],
  ['warehouse', 'Warehouse'],
  ['school', 'School'],
  ['construction', 'Construction'],
  ['clothing_textiles', 'Clothes shop'],
  ['security_agency', 'Security agency'],
];

const sizeText = (band: string) => {
  const [from, to] = band.split('-');
  return to ? t('{from} to {to}', { from: from!, to }) : band;
};

/** B02 and B02b: the name on the board, the kind and how many people work there. */
export default function BizBusiness() {
  const name = useScreenName();
  const fit = useFit();
  const { draft, patch, ready } = useSignUpDraft('business');
  const signUp = useBusinessSignUp();
  const options = useFormOptions();
  const [tried, setTried] = useState(false);
  const [other, setOther] = useState(name === 'B02b-OtherBusiness');
  const missing = signUp.missing('business');
  const isOther = other || (draft.kind !== null && !KINDS.some((k) => k.value === draft.kind));
  const sizes: readonly string[] = options.data?.business?.employeeCountBands?.length ? options.data.business.employeeCountBands : SIZES;
  const shape = KINDS.find((k) => k.value === draft.kind)?.shape ?? (isOther ? 'box' : 'store');
  const error = (bad: boolean) => tried && bad && say(missing);
  const badName = draft.name.trim().length < 2;
  const badKind = !badName && (!draft.kind || (draft.kind === 'other' && draft.otherKind.trim().length < 2));

  return (
    <Wiz
      head={{ step: 2, name: 'Your business', title: 'Name of your business', sub: 'Type it like on your name board', shape, back: 'B01-AboutYou' }}
      foot={
        <Btn
          label="Continue"
          busy={!ready}
          testID="b02-continue"
          onPress={() => {
            setTried(true);
            if (!missing) go('B03-Location');
          }}
        />
      }
    >
      <Field label="Business name" error={error(badName)}>
        <Input icon="edit" label="Business name" max={28} value={draft.name} onChange={(next) => patch({ name: next })} testID="b02-name" />
      </Field>
      <Field label="Kind of business" error={error(badKind)}>
        <Grid cols={3} gap={isOther || fit >= 2 ? 6 : 9}>
          {KINDS.map((kind) => (
            <TileBtn
              key={kind.value}
              icon={isOther ? undefined : kind.icon}
              title={kind.label}
              on={!isOther && draft.kind === kind.value}
              onPress={() => {
                setOther(false);
                patch({ kind: kind.value });
              }}
              testID={`kind-${kind.value}`}
            />
          ))}
          <TileBtn
            icon={isOther ? undefined : 'grid'}
            title="Other"
            on={isOther}
            onPress={() => {
              setOther(true);
              patch({ kind: 'other' });
            }}
            testID="kind-other"
          />
        </Grid>
      </Field>
      {isOther ? (
        <>
          <Input icon="edit" label="Your kind of business" placeholder="Type your business" max={30} value={draft.otherKind} onChange={(otherKind) => patch({ otherKind, kind: 'other' })} testID="b02-other" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
            {MORE.map(([value, label]) => (
              <Chip key={value} on={draft.kind === value} onPress={() => patch({ kind: value, otherKind: '' })}>
                {label}
              </Chip>
            ))}
          </ScrollView>
        </>
      ) : null}
      <Field label="How many people work there?" error={error(!badName && !badKind && !draft.size)}>
        <Grid cols={sizes.length > 4 ? 3 : 4} gap={8}>
          {sizes.map((band) => (
            <Chip key={band} square raw on={draft.size === band} onPress={() => patch({ size: band })} testID={`size-${band}`}>
              {sizeText(band)}
            </Chip>
          ))}
        </Grid>
      </Field>
    </Wiz>
  );
}
