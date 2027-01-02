import { Image, View } from 'react-native';
import { say } from '../../data/core';
import { workGroups } from '../../data/forms';
import { useOpenJobs } from '../../data/useOpenJobs';
import { t } from '../../i18n';
import { images } from '../../images';
import { useProfile } from '../../state';
import { C } from '../../theme';
import { Body, ErrorBox, Grid, Icon, Loading, Note, Screen, Stack, Tap, Top, Txt } from '../../ui';
import { workLook } from '../../work';
import { useFormOptions } from './common';
import { workPage } from './J10Home';

/** J12 all kinds of work. Numbers only when the server counts them. */
export default function J12AllWork() {
  const { id } = useProfile('job_seeker');
  const options = useFormOptions();
  const open = useOpenJobs(id ?? '');
  const count = new Map(open.works.map((w) => [w.trade, w.jobs]));
  const groups = workGroups(options.data?.trades ?? []);
  return (
    <Screen top={<Top title="All kinds of work" back="J10-Home" />}>
      <Body gap={22}>
        {options.isError && !options.data ? <ErrorBox error={options.error} onRetry={() => void options.refetch()} /> : null}
        {options.isPending ? <Loading rows={4} /> : null}
        {open.error ? <ErrorBox words={say(open.error)} onRetry={open.retry} /> : null}
        {options.data && groups.length === 0 ? <Txt v="sub">Jobs open here soon</Txt> : null}
        {open.open ? (
          <Note icon="bag">{`${open.open === 1 ? t('1 job open today.') : t('{n} jobs open today.', { n: open.open })} ${t('Tap the work you want.')}`}</Note>
        ) : options.data ? (
          <Note icon="bag">Tap the work you want.</Note>
        ) : null}
        {groups.map((group) => (
          <Stack key={group.name} gap={10}>
            <Txt v="h2">{group.name}</Txt>
            <Grid cols={3} gap={10}>
              {group.works.map((work) => {
                const look = workLook(work.name);
                const n = count.get(work.name);
                return (
                  <Tap key={work.name} {...workPage(work.name)} testID={`work-${work.name}`}>
                    {look.photo ? (
                      <Image source={images.work[look.photo]} style={{ width: '100%', height: 104, borderRadius: 16, backgroundColor: C.sky }} resizeMode="cover" accessibilityIgnoresInvertColors />
                    ) : (
                      <View style={{ height: 104, borderRadius: 16, backgroundColor: C.sky, alignItems: 'center', justifyContent: 'center' }}>
                        <Icon n={look.icon} size={36} color={C.royal} />
                      </View>
                    )}
                    <Txt lines={2} style={{ fontSize: 14, fontWeight: '800', marginTop: 4 }}>
                      {work.name}
                    </Txt>
                    {n === undefined ? null : <Txt v="small">{n === 1 ? '1 job' : t('{n} jobs', { n })}</Txt>}
                  </Tap>
                );
              })}
            </Grid>
          </Stack>
        ))}
      </Body>
    </Screen>
  );
}
