import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useAlertSettings } from '../../data/useAlerts';
import { say } from '../../data/core';
import type { Job } from '../../data/interest';
import { filterJobs, type JobFilter } from '../../data/useJobs';
import { useOpenJobs } from '../../data/useOpenJobs';
import { useDetails } from '../../data/useSeeker';
import { amount } from '../../data/words';
import { t } from '../../i18n';
import { back, go, reset, useParams, useScreenName } from '../../nav';
import { C, G } from '../../theme';
import { BlueTop, Btn, Card, Chip, Chips, CloseBtn, ErrorBox, IconBtn, Loading, Note, Photo, Row, Screen, Sheet, Stack, Stepper, Tap, TextBtn, Tile, Top, toast, Txt, Icon } from '../../ui';
import { workLook } from '../../work';
import { useMine } from './common';
import { BigJob } from './parts';


/** The shortcut pages and the word their jobs have in the name of the work. */
const SHORT: Readonly<Record<string, string>> = { 'J14-Driver': 'Driver', 'J14-Housekeeping': 'Housekeeping', 'J14-Security': 'Security', 'J14-Cook': 'Cook', 'J14-Helper': 'Helper', 'J14-Delivery': 'Delivery', 'J14-Sales': 'Sales' };

interface Filters {
  pay: number;
  km: number;
  shift: 'any' | 'day' | 'night';
  food: boolean;
  stay: boolean;
  sort: 'near' | 'pay';
}
const NONE: Filters = { pay: 0, km: 0, shift: 'any', food: false, stay: false, sort: 'near' };
const isOn = (f: Filters) => f.pay > 0 || f.km > 0 || f.shift !== 'any' || f.food || f.stay;
const toFilter = (f: Filters): JobFilter => ({ minPay: f.pay || null, maxKm: f.km || null, shift: f.shift, extras: [...(f.food ? ['food'] : []), ...(f.stay ? ['accommodation'] : [])], sort: f.sort });

function useList(profileId: string, work: string | undefined, q: string | undefined, area: string | undefined, f: Filters) {
  const search = { q: q ?? work, area, maxKm: f.km || undefined, minPayPaise: f.pay ? f.pay * 100 : undefined, shift: f.shift === 'any' ? undefined : f.shift, extras: [...(f.food ? ['food'] : []), ...(f.stay ? ['accommodation'] : [])], sort: f.sort === 'pay' ? ('pay' as const) : ('nearest' as const) };
  return useOpenJobs(profileId, search);
}

export default function J14Jobs() {
  const name = useScreenName() ?? 'J14-Jobs';
  const params = useParams();
  const { profileId, apps, profileError, retryProfile } = useMine();
  const details = useDetails(profileId);
  const alerts = useAlertSettings();
  const short = SHORT[name];
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const work = short ?? picked ?? params.work;
  const [filters, setFilters] = useState<Filters>(NONE);
  const [sheet, setSheet] = useState(name === 'J15-Filter');
  const open = useList(profileId, work, params.q, params.area, filters);

  // A server without the search of all jobs: filter and sort on the phone over the person's own list.
  const own = apps.jobs;
  const local = !open.available;
  const words = params.q ?? params.area;
  const jobs: (Job & { mine?: boolean })[] = useMemo(() => {
    if (!local) return open.jobs;
    const pool = work ? [...own.jobs, ...own.otherOpenings] : own.jobs;
    const rows = filterJobs(pool, { ...toFilter(filters), words });
    return work ? rows.filter((j) => j.trade.toLowerCase().includes(work.toLowerCase())) : rows;
  }, [local, open.jobs, own.jobs, own.otherOpenings, work, words, filters]);
  const list = local ? own : open;
  const more = list.more;
  const total = local ? jobs.length : (open.total ?? jobs.length);
  const waiting = list.waiting;
  const trades = (details.data?.values.trades as unknown as { trade: string }[] | null | undefined) ?? [];
  const chips = [...new Set([...trades.map((x) => x.trade), ...(open.works ?? []).map((w) => w.trade), ...own.jobs.map((j) => j.trade)])].slice(0, 8);
  const empty = !list.loading && !list.error && !waiting && jobs.length === 0 && list.available;
  const forced = name === 'J16-JobsEmpty' && !list.loading && jobs.length === 0;
  const count = (n: number) => (n === 1 ? t('1 job, nearest first') : t(filters.sort === 'pay' ? '{n} jobs, highest pay first' : '{n} jobs, nearest first', { n }));

  const filterSheet = (
    <Sheet
      open={sheet}
      onClose={() => (name === 'J15-Filter' ? back('J14-Jobs') : setSheet(false))}
      title="Filter and sort"
      foot={
        <>
          <Btn label={jobs.length === 1 ? 'Show 1 job' : t('Show {n} jobs', { n: total })} raw={jobs.length !== 1} busy={list.refreshing} onPress={() => setSheet(false)} testID="j15-show" />
          <TextBtn label="Clear all" onPress={() => setFilters(NONE)} />
        </>
      }
    >
      <View style={{ position: 'absolute', right: 12, top: -8 }}>
        <CloseBtn onPress={() => setSheet(false)} />
      </View>
      <Txt v="b">Pay from, each month</Txt>
      <Stepper label="Pay from, each month" value={filters.pay} min={0} max={50000} step={1000} onChange={(pay) => setFilters((f) => ({ ...f, pay }))} show={filters.pay ? amount(filters.pay * 100) : t('Any')} />
      <Txt v="b">How far</Txt>
      <Chips>
        {[0, 3, 5, 10].map((km) => (
          <Chip key={km} on={filters.km === km} onPress={() => setFilters((f) => ({ ...f, km }))}>
            {km ? t('{n} km', { n: km }) : 'Any'}
          </Chip>
        ))}
      </Chips>
      <Txt v="b">Shift</Txt>
      <Chips>
        {(['any', 'day', 'night'] as const).map((shift) => (
          <Chip key={shift} on={filters.shift === shift} onPress={() => setFilters((f) => ({ ...f, shift }))}>
            {shift === 'any' ? 'Any' : shift === 'day' ? 'Day' : 'Night'}
          </Chip>
        ))}
      </Chips>
      <Txt v="b">You also get</Txt>
      <Chips>
        <Chip on={filters.food} onPress={() => setFilters((f) => ({ ...f, food: !f.food }))}>
          Food given
        </Chip>
        <Chip on={filters.stay} onPress={() => setFilters((f) => ({ ...f, stay: !f.stay }))}>
          Stay given
        </Chip>
      </Chips>
      <Txt v="b">Sort by</Txt>
      <Chips>
        <Chip on={filters.sort === 'near'} onPress={() => setFilters((f) => ({ ...f, sort: 'near' }))}>
          Nearest
        </Chip>
        <Chip on={filters.sort === 'pay'} onPress={() => setFilters((f) => ({ ...f, sort: 'pay' }))}>
          Highest pay
        </Chip>
      </Chips>
    </Sheet>
  );

  const area = params.area ?? (typeof details.data?.values.locality === 'string' ? details.data.values.locality : null);
  const emptyPage = (
    <View style={{ alignItems: 'center', gap: 10, paddingVertical: 14 }}>
      <View>
        <Photo work={work ?? trades[0]?.trade} width={200} height={200} radius={100} />
        <View style={{ position: 'absolute', right: -2, bottom: 6, width: 56, height: 56, borderRadius: 28, backgroundColor: C.royal, alignItems: 'center', justifyContent: 'center' }}>
          <Icon n="search" size={26} color={C.white} />
        </View>
      </View>
      <Txt v="h2" center>
        {work && area ? t('No {work} job in {area} today', { work: t(work), area }) : 'No jobs match'}
      </Txt>
      <Txt v="sub" center>
        Look a little farther, or see all jobs. New jobs can come any day.
      </Txt>
      <Card kind="tint" row gap={12} style={{ alignSelf: 'stretch' }} onPress={() => void alerts.set.run({ jobUpdates: true }).then((r) => toast(r.ok ? 'We will tell you when a job comes.' : say(r.problem), !r.ok))}>
        <Tile n="bell" shape="round" />
        <View style={{ flex: 1 }}>
          <Txt v="b">Tell me when one comes</Txt>
          <Txt v="small">{alerts.data?.jobUpdates ? 'Job alerts are on' : 'We turn on job alerts for you'}</Txt>
        </View>
        <Icon n={alerts.data?.jobUpdates ? 'check' : 'plus'} size={20} color={C.royal} />
      </Card>
      {filters.km && filters.km < 10 ? <Btn label="Look farther, 10 km" onPress={() => setFilters((f) => ({ ...f, km: 10 }))} style={{ alignSelf: 'stretch' }} /> : null}
      <Btn label="See all jobs" kind="ghost" style={{ alignSelf: 'stretch' }} onPress={() => { setFilters(NONE); setPicked(undefined); reset('J14-Jobs'); }} />
    </View>
  );

  const body = (
    <Stack gap={12}>
      {profileError ? <ErrorBox error={profileError} onRetry={retryProfile} /> : null}
      {list.error ? <ErrorBox words={say(list.error)} onRetry={list.retry} /> : null}
      {list.loading ? <Loading kind="card" rows={3} /> : null}
      {!list.available ? <Note icon="clock">{list.reason?.text ?? 'Jobs open here soon'}</Note> : null}
      {waiting ? (
        <Card kind="tint" to={waiting.to} gap={4}>
          <Txt v="b">{say(waiting.title)}</Txt>
          <Txt v="small">{say(waiting.body)}</Txt>
        </Card>
      ) : null}
      {jobs.map((job, i) => (
        <BigJob key={job.id} job={job} apps={apps} big={i === 0} />
      ))}
      {empty || forced ? emptyPage : null}
      {more.error ? <ErrorBox words={say(more.error)} onRetry={more.load} /> : null}
      {more.has ? <Btn kind="ghost" label="Show more jobs" busy={more.loading} onPress={more.load} /> : null}
    </Stack>
  );

  if (short || params.work || name === 'J16-JobsEmpty') {
    return (
      <Screen top={<Top title={short ? t('Jobs: {work}', { work: t(short) }) : params.work ? t('Jobs: {work}', { work: t(params.work) }) : 'Jobs'} back="J10-Home" right={{ n: 'filter', label: 'Filter and sort', onPress: () => setSheet(true) }} />} tabs={['js', 'jobs']} over={filterSheet}>
        <View style={{ padding: 16, gap: 12 }}>
          {jobs.length ? <Txt v="small">{count(total)}</Txt> : null}
          {body}
        </View>
      </Screen>
    );
  }
  return (
    <Screen tabs={['js', 'jobs']} over={filterSheet}>
      <BlueTop style={{ paddingBottom: 46 }}>
        <Row between style={{ paddingHorizontal: 18, paddingTop: 8 }}>
          <Txt v="h1" style={{ color: C.white }} accessibilityRole="header">
            Jobs
          </Txt>
          <IconBtn n="bell" size={22} glass label="Notifications" to="J48-Notifications" />
        </Row>
        <Row gap={10} style={{ paddingHorizontal: 18 }}>
          <Tap onPress={() => go('J13-Search')} testID="j14-search" style={{ flex: 1, minHeight: 52, borderRadius: 14, backgroundColor: C.white, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 }}>
            <Icon n="search" size={20} color={C.soft} />
            <Txt raw={Boolean(words)} lines={1} style={{ flex: 1, color: C.soft }}>
              {words ?? 'Search jobs'}
            </Txt>
          </Tap>
          <IconBtn n="filter" size={22} glass dot={isOn(filters)} label="Filter and sort" onPress={() => setSheet(true)} testID="j14-filter" />
        </Row>
      </BlueTop>
      <View style={{ marginTop: -36, marginHorizontal: 16, borderRadius: 20, backgroundColor: C.white, paddingVertical: 12, boxShadow: '0px 14px 26px -18px rgba(7,27,77,.6)' }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 10 }}>
          {[undefined, ...chips].map((trade) => {
            const on = trade === work;
            return (
              <Tap key={trade ?? 'all'} on={on} role="radio" onPress={() => setPicked(trade)} style={{ width: 66, alignItems: 'center', gap: 6 }}>
                <View style={{ width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.royal : C.sky, backgroundImage: on ? G.tile : 'none' }}>
                  <Icon n={trade ? workLook(trade).icon : 'grid'} size={22} color={on ? C.white : C.royal} />
                </View>
                <Txt center lines={2} style={{ fontSize: 12.5, fontWeight: '700', color: on ? C.royal : C.navy }}>
                  {trade ?? 'All'}
                </Txt>
              </Tap>
            );
          })}
        </ScrollView>
      </View>
      <View style={{ padding: 16, gap: 12 }}>
        {jobs.length ? (
          <Row between>
            <Txt v="small">{count(total)}</Txt>
            <TextBtn label={isOn(filters) ? 'Filter is on' : 'Sort'} size={14} onPress={() => setSheet(true)} />
          </Row>
        ) : null}
        {body}
      </View>
    </Screen>
  );
}
