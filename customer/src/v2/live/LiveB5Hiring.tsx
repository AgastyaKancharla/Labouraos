import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { useNow } from '@/lib/useNow';
import { t2 } from '../i18n';
import { Btn, Col, Header, Note, NOTE_FG, Screen, Seg, Tabs, Txt, ic } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, useMyProfile } from './accountParts';
import { CalmCard, InterviewCard } from './designBusiness';
import { Matches, businessTab, interviewTold, useMatches, type BizTab } from './matchParts';
import { useMeetingsOn } from './payParts';
import { useShopCheck } from './shopParts';

/**
 * The Interviews tab of a business (it was "Hiring", and listed the same vacancies as People: owner, 27 Dec 2026). Here are
 * only people who said yes too, from picking the time to the result: To do (the business has to act), Coming (a fixed
 * interview, or the other side has to act) and Done. The vacancies have their own page (LiveB8Setup).
 * A result of an interview that Laboura's team fixed is not taken here: it needs a code to the owner's number, so the
 * team takes it on a call.
 */

const TABS: readonly BizTab[] = ['todo', 'coming', 'done'];
const TAB_WORDS: Record<BizTab, string> = { todo: 'To do', coming: 'Coming', done: 'Done' };

export default function LiveB5Hiring() {
  const meetings = useMeetingsOn();
  const api = useCustomerApi();
  const now = useNow();
  const mine = useMyProfile('business');
  const profileId = mine.profile?.id ?? '';
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });
  // The shop is shown on this page: when that step is done the page opens at its top, where the next step stands.
  const { data: shop } = useShopCheck(profileId);
  const { matches, list } = useMatches(profileId);
  const biz = home.data?.kind === 'business' ? home.data : null;
  const failed = mine.error ?? (home.isError ? home.error : null);

  // The team's own interviews. One of a match is told by its match card, so it is not said twice.
  const told = interviewTold(matches);
  const byTeam = biz?.interviews ?? [];
  const team: Record<BizTab, typeof byTeam> = {
    todo: told ? [] : byTeam.filter((iv) => iv.state === 'result_due'),
    coming: byTeam.filter((iv) => iv.state !== 'result_due' && iv.state !== 'result_sent'),
    done: byTeam.filter((iv) => iv.state === 'result_sent'),
  };
  const count = (tab: BizTab) => matches.filter((m) => businessTab(m) === tab).length + team[tab].length;
  const [picked, setPicked] = useState<BizTab | null>(null);
  // Opens where something is: first what waits for the business.
  const tab = picked ?? TABS.find((x) => count(x) > 0) ?? 'todo';
  const label = (key: BizTab) => `${t2(TAB_WORDS[key])} · ${count(key)}`;
  const nothing = TABS.every((x) => count(x) === 0) && !list.isError;

  return (
    <Screen testID="b5-hiring" page={`${shop?.state ?? ''}|${tab}`} header={<Header title="Interviews" sub="People who said yes too" />} tabs={<Tabs kind="biz" active="hiring" plain />}>
      {failed ? <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void home.refetch())} /> : null}
      {!failed && (!biz || (meetings && list.isLoading)) ? <LoadingBody /> : null}
      {!failed && biz && !(meetings && list.isLoading) ? (
        nothing ? (
          <CalmCard d={ic.cal} title="No one has said yes yet" body={meetings ? 'Tap Interested on people you like. When they say yes too, they show here.' : 'When an interview is fixed, its day and time show here.'} testID="b5-none">
            <Btn label="See people" block to="B3People" testID="b5-people" />
          </CalmCard>
        ) : (
          <>
            <Seg options={TABS.map(label)} value={label(tab)} onChange={(next) => setPicked(TABS.find((key) => label(key) === next) ?? null)} />
            <Matches side="business" profile={mine.profile} now={now} show={(m) => businessTab(m) === tab} />
            {team[tab].map((iv) => <InterviewCard key={iv.id} iv={iv} past={tab === 'done'} testID={`b5-interview-${iv.id}`} />)}
            {tab === 'todo' && team.todo.length > 0 ? (
              <Col gap={8}>
                <Note tone="warn">
                  <Txt v="note" color={NOTE_FG.warn} testID="b5-result-call">
                    Tell Laboura how the interview went. Ask for a call, and our team will note your answer.
                  </Txt>
                </Note>
                <AskForCall profileId={profileId} topic="interview" testID="b5-call" />
              </Col>
            ) : null}
            {count(tab) === 0 ? <CalmCard d={tab === 'done' ? ic.check : ic.cal} title={tab === 'todo' ? 'Nothing to do now' : tab === 'coming' ? 'No interview is coming' : 'Nothing done yet'} testID={`b5-empty-${tab}`} /> : null}
          </>
        )
      ) : null}
    </Screen>
  );
}
