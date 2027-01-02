import { useState } from 'react';
import { View } from 'react-native';
import type { Trade } from '@/api/types';
import { say } from '../../data/core';
import { addOwnWork, findWork, maxWorks, onlyOwnWork, toggleWork } from '../../data/forms';
import { useFormOptions, useSeekerSignUp } from '../../data/useRegister';
import { t } from '../../i18n';
import { back, go, useScreenName } from '../../nav';
import { useSignUpDraft } from '../../state/drafts';
import { C } from '../../theme';
import { Btn, Chip, Chips, ErrorBox, Field, Grid, Input, Loading, Note, Sheet, Stepper, TileBtn, toast, Txt, useFit } from '../../ui';
import { workLook } from '../../work';
import { Wiz } from './parts';

/** The eight works of the design's tiles, found by name in the server's list. */
const FIRST = [/deliver/i, /^driver/i, /^cook/i, /housekeep/i, /secur/i, /^sales/i, /helper/i, /waiter|steward/i];
const LANGUAGES = ['Kannada', 'Hindi', 'English', 'Telugu', 'Tamil', 'Malayalam'];

export function tilesOf(trades: readonly Trade[]): Trade[] {
  const picked: Trade[] = [];
  for (const test of FIRST) {
    const found = trades.find((trade) => test.test(trade.name) && !picked.includes(trade));
    if (found) picked.push(found);
  }
  for (const trade of trades) {
    if (picked.length >= 8) break;
    if (!picked.includes(trade)) picked.push(trade);
  }
  return picked;
}

const yearsText = (n: number) => (n === 0 ? t('New') : n === 1 ? t('1 year') : n >= 10 ? t('10+ years') : t('{n} years', { n }));

/** J03 and J03b: the kinds of work, years, and the languages spoken. */
export default function Work() {
  const name = useScreenName();
  const fit = useFit();
  const { draft, patch, ready } = useSignUpDraft('job_seeker');
  const options = useFormOptions();
  const signUp = useSeekerSignUp();
  const [sheet, setSheet] = useState<'more' | 'own' | null>(name === 'J03b-AddOwnWork' ? 'own' : null);
  const [search, setSearch] = useState('');
  const [own, setOwn] = useState('');
  const [years, setYears] = useState(1);
  const [last, setLast] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  const trades = options.data?.trades ?? [];
  const most = maxWorks(options.data ?? undefined);
  const tiles = tilesOf(trades);
  const picked = (work: string) => draft.works.some((w) => w.name === work);
  const now = draft.works.find((w) => w.name === last) ?? draft.works[draft.works.length - 1];
  const missing = signUp.missing('work');
  const spoken = options.data?.languages?.spokenSuggestions?.length ? options.data.languages.spokenSuggestions.slice(0, 6) : LANGUAGES;
  const extra = draft.works.filter((w) => !tiles.some((tile) => tile.name === w.name));

  const full = () => toast(t('Pick up to {n} kinds of work.', { n: most }), true);
  const toggle = (work: string) => {
    const out = toggleWork(draft.works, work, most);
    if (out.full) full();
    else {
      patch({ works: out.works });
      setLast(work);
    }
  };
  const closeOwn = () => {
    setSheet(null);
    if (name === 'J03b-AddOwnWork') back('J03-Work');
  };
  const add = (typed: string) => {
    const out = addOwnWork(draft.works, typed, trades, most);
    if (out.full) return full();
    if (out.works === draft.works && typed.trim().length < 2) return;
    const added = out.works[out.works.length - 1];
    patch({ works: out.works.map((w) => (w === added ? { ...w, years } : w)) });
    setLast(added?.name ?? null);
    setOwn('');
    closeOwn();
  };
  const close = own.trim().length > 1 ? findWork(trades, own.trim().slice(0, 3)).slice(0, 3) : [];

  return (
    <Wiz
      head={{ step: 2, name: 'Your work', title: 'What work do you do?', sub: 'Tap all the work you can do', shape: workLook(now?.name).shape, back: 'J01-AboutYou' }}
      foot={
        <Btn
          label="Continue"
          busy={!ready}
          testID="j03-continue"
          onPress={() => {
            setTried(true);
            if (!missing) go('J04-Area');
          }}
        />
      }
      over={
        <>
          <Sheet open={sheet === 'more'} onClose={() => setSheet(null)} title="More work" foot={<Btn label="Done" onPress={() => setSheet(null)} testID="j03-done" />}>
            <Input search icon="search" label="Search work" placeholder="Search work" value={search} onChange={setSearch} />
            <Chips>
              {findWork(trades, search).map((trade) => (
                <Chip key={trade.name} on={picked(trade.name)} onPress={() => toggle(trade.name)}>
                  {trade.name}
                </Chip>
              ))}
            </Chips>
            <Btn
              kind="ghost"
              icon="plus"
              label="Add my own work"
              testID="j03-own"
              onPress={() => {
                setOwn(search);
                setSheet('own');
              }}
            />
          </Sheet>
          <Sheet open={sheet === 'own'} onClose={closeOwn} title="Add my own work" foot={<Btn raw label={own.trim().length > 1 ? t('Add {name}', { name: own.trim() }) : t('Add')} kind={own.trim().length > 1 ? 'primary' : 'wait'} onPress={() => add(own)} testID="j03b-add" />}>
            <Field label="Your work">
              <Input label="Your work" placeholder="Painter, tailor, gardener" max={30} value={own} onChange={setOwn} testID="j03b-name" />
            </Field>
            {close.length ? (
              <View style={{ gap: 8 }}>
                <Txt v="small">Did you mean one of these?</Txt>
                <Chips>
                  {close.map((trade) => (
                    <Chip key={trade.name} onPress={() => add(trade.name)}>
                      {trade.name}
                    </Chip>
                  ))}
                </Chips>
              </View>
            ) : null}
            <Field label="How many years?">
              <Stepper label="How many years?" min={0} max={10} value={years} onChange={setYears} show={yearsText(years)} />
            </Field>
            <Note tone="info" icon="users">
              Our team checks it and adds it to the work list.
            </Note>
          </Sheet>
        </>
      }
    >
      {options.loading ? <Loading rows={3} /> : null}
      {options.error ? <ErrorBox words={say(options.error)} onRetry={options.retry} /> : null}
      {options.data ? (
        <Grid cols={3} gap={fit >= 2 ? 6 : 8}>
          {tiles.map((trade) => (
            <TileBtn key={trade.name} icon={workLook(trade.name).icon} title={trade.name} on={picked(trade.name)} onPress={() => toggle(trade.name)} testID={`work-${trade.name}`} />
          ))}
          <TileBtn icon="grid" raw title={extra.length ? `${t(extra[extra.length - 1]!.name)}${extra.length > 1 ? ` +${extra.length - 1}` : ''}` : t('More work')} on={extra.length > 0} onPress={() => setSheet('more')} testID="work-more" />
        </Grid>
      ) : null}
      {now ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: fit >= 2 ? 4 : 8, paddingLeft: 13, borderRadius: 18, backgroundColor: C.box }}>
          <View style={{ flex: 1 }}>
            <Txt v="small">Experience</Txt>
            <Txt raw v="b" lines={2}>
              {t(now.name)}
            </Txt>
          </View>
          <Stepper style={{ width: 164 }} label="Experience" min={0} max={10} value={now.years} onChange={(n) => patch({ works: draft.works.map((w) => (w === now ? { ...w, years: n } : w)) })} show={yearsText(now.years)} />
        </View>
      ) : (
        <Txt v="b" center>
          Tap your work above first.
        </Txt>
      )}
      {onlyOwnWork(draft) ? <Note tone="warn" icon="clock">We add it first, then you can apply.</Note> : null}
      <Field label="Languages you speak" error={tried && missing && say(missing)}>
        <Grid cols={3} gap={fit >= 2 ? 6 : 8}>
          {spoken.map((language) => {
            const on = draft.languages.includes(language);
            return (
              <Chip key={language} square style={{ paddingHorizontal: 1 }} on={on} onPress={() => patch({ languages: on ? draft.languages.filter((x) => x !== language) : [...draft.languages, language] })}>
                {language}
              </Chip>
            );
          })}
        </Grid>
      </Field>
    </Wiz>
  );
}
