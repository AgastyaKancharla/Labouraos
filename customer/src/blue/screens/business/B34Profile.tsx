/** B34: the business's own page and its list. B35: its details, changed one at a time. */
import { useState } from 'react';
import { View } from 'react-native';
import type { ProfileDetails } from '@/api/types';
import { useTeamMessage } from '../../data/useTeamMessage';
import { useBusiness, type BusinessNow } from '../../data/useBusiness';
import { say, line } from '../../data/core';
import { t } from '../../i18n';
import { clock } from '../../i18n/format';
import { useScreenName } from '../../nav';
import { C } from '../../theme';
import { Body, Btn, Card, Field, Gold, IconBtn, Input, Li, Note, Photo, Row, Screen, Select, Sheet, Top, Txt, toast } from '../../ui';
import { Loaded, Problems, useBizMe } from './parts';

export default function B34Profile() {
  return useScreenName() === 'B35-Details' ? <Details /> : <Profile />;
}

const word = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => t(x)).join(', ') : '');

function Profile() {
  const me = useBizMe();
  const biz = useBusiness(me.profileId);
  const values = biz.details.data?.values;
  const name = word(values?.name) || biz.home.data?.name || '';
  const owner = me.owner;
  const rows: { icon: Parameters<typeof Li>[0]['icon']; title: string; to: Parameters<typeof Li>[0]['to'] }[] = [
    { icon: 'shop', title: 'Business details', to: 'B35-Details' },
    { icon: 'users', title: 'My staff', to: 'B30-MyStaff' },
    { icon: 'cal', title: 'Interviews', to: 'B24-Interviews' },
    ...(owner ? [{ icon: 'rupee' as const, title: 'Payments and invoices', to: 'B36-Payments' as const }] : []),
    { icon: 'doc', title: 'My agreement', to: 'B38-Agreement' },
    { icon: 'user', title: 'People who can log in', to: 'B39-Team' },
    { icon: 'gear', title: 'Settings', to: 'J49-Settings' },
    { icon: 'help', title: 'Help & Support', to: 'H01-Help' },
    { icon: 'info', title: 'About', to: 'H09-About' },
    { icon: 'logout', title: 'Logout', to: 'H10-Logout' },
  ];
  return (
    <Screen tabs={['biz', 'profile']} top={<Top title="Profile" back="B10-Home" />}>
      <Body gap={12}>
        <Loaded load={biz.home}>
          {() => (
            <Card gap={10}>
              <Photo work={biz.vacancies[0]?.trade ?? ''} uri={biz.shop.data?.photoUrl ?? undefined} height={130} radius={16} />
              <Row between>
                <Txt raw v="h2" style={{ flexShrink: 1 }}>
                  {name}
                </Txt>
                {biz.verified ? <Gold /> : null}
              </Row>
              <Txt raw v="small">
                {[word(values?.locality), biz.home.data?.code].filter(Boolean).join(', ')}
              </Txt>
            </Card>
          )}
        </Loaded>
        {biz.onHold ? <Note tone="warn">{say(biz.onHold)}</Note> : null}
        <View>
          {rows.map((r, i) => (
            <Li key={r.title} icon={r.icon} title={r.title} to={r.to} last={i === rows.length - 1} />
          ))}
        </View>
      </Body>
    </Screen>
  );
}

const FIELDS: { field: string; label: string; max: number }[] = [
  { field: 'name', label: 'Business name', max: 80 },
  { field: 'ownerName', label: 'Your name', max: 80 },
  { field: 'businessType', label: 'Kind of business', max: 0 },
  { field: 'shopNumber', label: 'Shop number', max: 20 },
  { field: 'street', label: 'Street', max: 80 },
  { field: 'landmark', label: 'Landmark', max: 80 },
  { field: 'locality', label: 'Area', max: 0 },
  { field: 'pincode', label: 'PIN code', max: 6 },
  { field: 'openingTime', label: 'Opens at', max: 0 },
  { field: 'closingTime', label: 'Closes at', max: 0 },
  { field: 'workingDays', label: 'Open days', max: 0 },
  { field: 'billingName', label: 'Name on the bill', max: 100 },
  { field: 'billingEmail', label: 'Email', max: 100 },
];

const HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const shownValue = (field: string, v: unknown) => (field === 'openingTime' || field === 'closingTime' ? (typeof v === 'string' && v ? clock(v) : '') : field === 'businessType' && typeof v === 'string' ? t(v) : word(v));

function Details() {
  const me = useBizMe();
  const biz = useBusiness(me.profileId);
  const [open, setOpen] = useState<(typeof FIELDS)[number] | null>(null);
  return (
    <Screen top={<Top title="Business details" back="B34-Profile" />}>
      <Body gap={4}>
        <Loaded load={biz.details}>{(data) => <Rows data={data} biz={biz} onEdit={setOpen} />}</Loaded>
      </Body>
      {open && biz.details.data ? <Edit key={open.field} field={open} data={biz.details.data} biz={biz} onClose={() => setOpen(null)} /> : null}
    </Screen>
  );
}

function Rows({ data, biz, onEdit }: { data: ProfileDetails; biz: BusinessNow; onEdit: (f: (typeof FIELDS)[number]) => void }) {
  const me = useBizMe();
  const team = useTeamMessage(me.profileId);
  const gst = biz.shop.data?.proofKinds?.includes('gst') && biz.shop.data.canDo;
  const [number, setNumber] = useState('');
  const ask = async (label: string) => {
    const out = await team.send.run(`Change a business detail: ${label}`);
    if (out.ok) toast('Sent. The answer comes in your messages.');
  };
  return (
    <>
      {FIELDS.map((f) => {
        const lock = biz.details.lockOf(f.field);
        const value = shownValue(f.field, data.values[f.field]);
        return (
          <View key={f.field} style={{ borderBottomWidth: 1, borderBottomColor: C.line, paddingVertical: 8, gap: 2 }}>
            <Row between>
              <View style={{ flex: 1 }}>
                <Txt v="small">{f.label}</Txt>
                <Txt raw v="b">
                  {value || t('Not given')}
                </Txt>
              </View>
              {lock ? null : f.max > 0 || f.field === 'openingTime' || f.field === 'closingTime' ? (
                <IconBtn n="edit" label="Edit" onPress={() => onEdit(f)} />
              ) : data.canEdit && team.available ? (
                <IconBtn n="chat" label="Ask us to change" onPress={() => void ask(f.label)} />
              ) : null}
            </Row>
            {biz.details.waiting(f.field) ? <Txt v="small">Our team looks at your change first.</Txt> : null}
            {lock && data.canEdit ? <Txt v="small">{say(line(lock))}</Txt> : null}
          </View>
        );
      })}
      {!data.canEdit ? <Note icon="info">Only the owner of the business can change this.</Note> : null}
      <Problems problem={team.send.error} />
      {gst ? (
        <View style={{ gap: 8, paddingTop: 10 }}>
          <Field label="GST number" hint="Only if your business has one">
            <Input value={number} onChange={(v) => setNumber(v.toUpperCase().slice(0, 15))} label="GST number" max={15} testID="b35-gst" />
          </Field>
          <Btn kind="ghost" label="Send GST number" disabled={number.length !== 15} busy={biz.shop.giveProof.pending} onPress={() => void biz.shop.giveProof.run({ kind: 'gst', number })} />
          <Problems problem={biz.shop.giveProof.error} />
        </View>
      ) : null}
      {biz.shop.data?.canDo ? <Btn kind="ghost" icon="camera" label="Change the shop photo" to="B04-ShopPhoto" /> : null}
    </>
  );
}

function Edit({ field, data, biz, onClose }: { field: (typeof FIELDS)[number]; data: ProfileDetails; biz: BusinessNow; onClose: () => void }) {
  const old = data.values[field.field];
  const [value, setValue] = useState(typeof old === 'string' ? old : '');
  const time = field.field === 'openingTime' || field.field === 'closingTime';
  const save = async () => {
    const out = await biz.details.save.run({ [field.field]: value.trim() });
    if (!out.ok) return;
    toast('Saved');
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={field.label} foot={<Btn label="Save" disabled={!value.trim() || value.trim() === old} busy={biz.details.save.pending} onPress={() => void save()} testID="b35-save" />}>
      {time ? (
        <Select label={field.label} value={value} options={HOURS.map((h) => ({ value: h, label: clock(h), raw: true }))} onChange={setValue} />
      ) : (
        <Input value={value} onChange={setValue} label={field.label} max={field.max} keyboard={field.field === 'pincode' ? 'number-pad' : field.field === 'billingEmail' ? 'email-address' : undefined} testID="b35-value" />
      )}
      <Problems problem={biz.details.save.error} />
    </Sheet>
  );
}
