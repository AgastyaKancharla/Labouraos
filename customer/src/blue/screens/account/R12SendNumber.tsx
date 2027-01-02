import { useState } from 'react';
import type { LeadKind } from '@/api/types';
import { say } from '../../data/core';
import { useMe } from '../../data/useMe';
import { useReferral, type LeadTyped } from '../../data/useReferral';
import { replace } from '../../nav';
import { Body, Btn, Field, Foot, Grid, Input, Screen, Stack, Tick, TileBtn, Top, Wrong } from '../../ui';
import { Loaded } from './parts';
import { lastLead } from './partner';

const EMPTY: LeadTyped = { name: '', phone: '', kind: null, area: '', agreed: false };

/** R12: a name and number, only when that person agreed. */
export default function R12SendNumber() {
  const me = useMe('referral_partner');
  const ref = useReferral(me.profileId);
  const [typed, setTyped] = useState<LeadTyped>(EMPTY);
  const [tried, setTried] = useState(false);
  const set = (change: Partial<LeadTyped>) => setTyped((now) => ({ ...now, ...change }));
  const missing = ref.missing(typed);
  const kind = (value: LeadKind) => set({ kind: value });
  const open = ref.canSendNumber;
  const send = async () => {
    setTried(true);
    if (missing) return;
    if (!(await ref.sendLead.run(typed)).ok) return;
    lastLead.set({ name: typed.name.trim(), at: new Date().toISOString() });
    replace('R13-NumberSent');
  };
  return (
    <Screen
      top={<Top title="Send their number" back="R11-Refer" />}
      foot={
        <Foot>
          {open ? <Btn label="Send" busy={ref.sendLead.pending} kind={missing ? 'wait' : 'primary'} onPress={() => void send()} testID="r12-send" /> : <Btn label="Share your link" to="R11-Refer" />}
        </Foot>
      }
    >
      <Body gap={16}>
        <Loaded of={[me, ref.home, ref.leads]}>
          {open ? (
            <Stack gap={16}>
              <Field label="Their name">
                <Input label="Their name" value={typed.name} onChange={(name) => set({ name })} caps="words" max={80} testID="r12-name" />
              </Field>
              <Field label="Their mobile number">
                <Input label="Their mobile number" value={typed.phone} onChange={(phone) => set({ phone })} keyboard="number-pad" max={10} placeholder="10-digit number" testID="r12-phone" />
              </Field>
              <Field label="What do they need?">
                <Grid cols={2}>
                  <TileBtn icon="bag" title="Needs a job" on={typed.kind === 'job_seeker'} onPress={() => kind('job_seeker')} />
                  <TileBtn icon="shop" title="Needs staff" on={typed.kind === 'business'} onPress={() => kind('business')} />
                </Grid>
              </Field>
              <Field label="Their area">
                <Input icon="pin" label="Their area" value={typed.area} onChange={(area) => set({ area })} max={80} testID="r12-area" />
              </Field>
              <Tick framed on={typed.agreed} onChange={(agreed) => set({ agreed })} title="They agreed Laboura can call" miss={tried && !typed.agreed} testID="r12-tick" />
              {tried && missing ? <Wrong raw>{say(missing)}</Wrong> : null}
              {ref.sendLead.error ? <Wrong raw>{say(ref.sendLead.error)}</Wrong> : null}
            </Stack>
          ) : (
            <Stack>
              <Wrong>{ref.checksLeft ? 'You can send a number after your four checks are done.' : 'We do not take numbers in the app now. Share your link instead.'}</Wrong>
            </Stack>
          )}
        </Loaded>
      </Body>
    </Screen>
  );
}
