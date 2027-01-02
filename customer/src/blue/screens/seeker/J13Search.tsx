import { useEffect, useState } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { secureStorage } from '@/lib/storage';
import { findWork } from '../../data/forms';
import { useOpenJobs } from '../../data/useOpenJobs';
import { t } from '../../i18n';
import { images } from '../../images';
import { go } from '../../nav';
import { useProfile } from '../../state';
import { C } from '../../theme';
import { Body, Card, Chip, Chips, Field, Input, Li, Row, Screen, Stack, Tap, TextBtn, Tile, Top, Txt } from '../../ui';
import { workLook } from '../../work';
import { useFormOptions } from './common';
import { workPage } from './J10Home';

const KEY = 'laboura_recent_searches';
const MOST = 5;

/** J13 search: the words go to the list of jobs; the last ones stay on this phone only. */
export default function J13Search() {
  const { id } = useProfile('job_seeker');
  const options = useFormOptions();
  const open = useOpenJobs(id ?? '');
  const [typed, setTyped] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    void secureStorage.getItem(KEY).then((raw) => {
      try {
        const saved: unknown = raw ? JSON.parse(raw) : [];
        if (Array.isArray(saved)) setRecent(saved.filter((x): x is string => typeof x === 'string'));
      } catch {
        /* A broken copy: nothing recent. */
      }
    });
  }, []);
  const keep = (next: string[]) => {
    setRecent(next);
    void secureStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
  };
  const search = (words: string) => {
    const q = words.trim();
    if (!q) return;
    keep([q, ...recent.filter((x) => x !== q)].slice(0, MOST));
    go('J14-Jobs', { q });
  };
  const trades = options.data?.trades ?? [];
  const found = typed.trim() ? findWork(trades, typed).slice(0, 6) : [];
  const popular = (open.works.length ? [...open.works].sort((a, b) => b.jobs - a.jobs).map((w) => w.trade) : trades.map((w) => w.name)).slice(0, 8);
  return (
    <Screen top={<Top title="Search" back="J10-Home" />}>
      <Body gap={18}>
        <Field label="Work or area">
          <Input search icon="search" label="Work or area" placeholder="Type work or area" value={typed} onChange={setTyped} onDone={() => search(typed)} testID="j13-box" />
        </Field>
        {found.length ? (
          <View>
            {found.map((w, i) => (
              <Li key={w.name} icon="search" title={w.name} {...workPage(w.name)} last={i === found.length - 1} />
            ))}
          </View>
        ) : null}
        {typed.trim() ? <Li icon="search" title={t('Search for “{words}”', { words: typed.trim() })} rawSub onPress={() => search(typed)} last /> : null}
        <Card kind="tint" row to="J14-Jobs" gap={12}>
          <Tile n="pin" shape="round" />
          <View style={{ flex: 1 }}>
            <Txt v="b">Jobs near you</Txt>
            <Txt v="small">Nearest first</Txt>
          </View>
        </Card>
        {recent.length ? (
          <Stack gap={4}>
            <Row between>
              <Txt v="h2">Recent searches</Txt>
              <TextBtn label="Clear recent" onPress={() => keep([])} />
            </Row>
            {recent.map((q, i) => (
              <Li key={q} icon="clock" title={q} raw onPress={() => search(q)} last={i === recent.length - 1} />
            ))}
          </Stack>
        ) : null}
        {open.areas.length ? (
          <Stack gap={10}>
            <Txt v="h2">Popular areas</Txt>
            <Chips>
              {open.areas.slice(0, 6).map((a) => (
                <Chip key={a.area} raw onPress={() => go('J14-Jobs', { area: a.area })}>
                  {a.area}
                </Chip>
              ))}
            </Chips>
          </Stack>
        ) : null}
        {popular.length ? (
          <Stack gap={10}>
            <Txt v="h2">Popular work</Txt>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
              {popular.map((trade) => {
                const look = workLook(trade);
                return (
                  <Tap key={trade} {...workPage(trade)} style={{ width: 78, alignItems: 'center', gap: 6 }}>
                    {look.photo ? <Image source={images.work[look.photo]} style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: C.sky }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <Tile n={look.icon} shape="round" size={76} />}
                    <Txt center lines={2} style={{ fontSize: 13, fontWeight: '700' }}>
                      {trade}
                    </Txt>
                  </Tap>
                );
              })}
            </ScrollView>
          </Stack>
        ) : null}
      </Body>
    </Screen>
  );
}
