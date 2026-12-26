import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, searchParams } from '@/test/expo-router-mock';
import { kiran, renderWithApp } from '@/test/render';
import FollowUpScreen from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const task = {
  id: 't-9', code: 'FT-00009', kind: 'repeat_business_day_30', kindLabel: 'Repeat business — day 30', status: 'pending',
  dueAt: '2026-11-23T04:30:00.000Z', subjectType: 'business', subjectId: 'b-4', relatedType: 'placement', relatedId: 'pl-3',
  answer: null, completedAt: null, answers: ['needs_more_staff', 'no_staff_needed_now'], callPurpose: 'follow_up',
  business: { id: 'b-4', code: 'BZ-00004', name: 'Green Leaf Café', locality: 'Jayanagar', contactName: 'Suresh', phoneLast4: '1100', mine: true },
  jobSeeker: null,
};

describe('FA26 Follow-up task (21 Nov, M4)', () => {
  it('kind label, Call owner, what they said once answered, Done → POST /follow-up-tasks/:id/complete, then Add the vacancy', async () => {
    searchParams.current = { id: 't-9' };
    const sent: { url: string; body: unknown }[] = [];
    await renderWithApp(<FollowUpScreen />, {
      signedInAs: kiran,
      route: (url, init) => {
        if (url.endsWith('/field-work/follow-ups/t-9')) return { status: 200, body: task };
        if (url.endsWith('/calls') && init.method === 'POST') {
          sent.push({ url, body: JSON.parse(String(init.body)) });
          return { status: 201, body: { callRecordId: 'c-7' } };
        }
        if (url.endsWith('/calls/c-7')) return { status: 200, body: { id: 'c-7', answered: true, providerStatus: 'answered' } };
        if (url.endsWith('/follow-up-tasks/t-9/complete')) {
          sent.push({ url, body: JSON.parse(String(init.body)) });
          return { status: 201, body: {} };
        }
        return undefined;
      },
    });
    await waitFor(() => screen.getByTestId('fu-card'));
    expect(screen.getByTestId('fu-card')).toHaveTextContent(/Green Leaf Café.*Repeat business — day 30.*FT-00009/);
    await fireEvent.press(screen.getByTestId('fu-call'));
    await waitFor(() => screen.getByTestId('fu-answer-needs_more_staff'));
    expect(sent[0].body).toEqual({ subjectType: 'business', subjectId: 'b-4', purpose: 'follow_up' });
    expect(screen.getByTestId('fu-complete')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('fu-answer-needs_more_staff'));
    await fireEvent.press(screen.getByTestId('fu-complete'));
    await waitFor(() => screen.getByTestId('fu-done'));
    expect(sent[1]).toEqual({ url: 'https://api.test/follow-up-tasks/t-9/complete', body: { callRecordId: 'c-7', answer: 'needs_more_staff' } });
    await fireEvent.press(screen.getByTestId('fu-add-vacancy'));
    expect(router.replace).toHaveBeenLastCalledWith('/businesses/vacancy/new?businessId=b-4');
  });

  it('a done follow-up says so', async () => {
    searchParams.current = { id: 't-9' };
    await renderWithApp(<FollowUpScreen />, {
      signedInAs: kiran,
      route: (url) => (url.endsWith('/field-work/follow-ups/t-9') ? { status: 200, body: { ...task, status: 'done' } } : undefined),
    });
    await waitFor(() => expect(screen.getByTestId('fu-done')).toHaveTextContent('This follow-up is done.'));
    expect(screen.queryByTestId('fu-call')).toBeNull();
  });
});

describe('FA26: a request to change an interview time (4 Dec 2026)', () => {
  it('shows their words, opens the interview to change it, and offers only "Nothing to change" after the call', async () => {
    searchParams.current = { id: 't-10' };
    const timeTask = {
      ...task, id: 't-10', code: 'FT-00010', kind: 'interview_time_change', kindLabel: 'Change the interview time',
      relatedType: 'interview', relatedId: 'iv-30', answers: ['no_change_needed'], note: 'Owner is away on Monday',
    };
    await renderWithApp(<FollowUpScreen />, {
      signedInAs: kiran,
      route: (url, init) => {
        if (url.endsWith('/field-work/follow-ups/t-10')) return { status: 200, body: timeTask };
        if (url.endsWith('/calls') && init.method === 'POST') return { status: 201, body: { callRecordId: 'c-8' } };
        if (url.endsWith('/calls/c-8')) return { status: 200, body: { id: 'c-8', answered: true, providerStatus: 'answered' } };
        return undefined;
      },
    });
    expect(await screen.findByTestId('fu-time-change')).toHaveTextContent(/Change time \(or Cancel interview\)/);
    expect(screen.getByTestId('fu-time-change-note')).toHaveTextContent(/Owner is away on Monday/);
    await fireEvent.press(screen.getByTestId('fu-open-interview'));
    expect(router.push).toHaveBeenLastCalledWith('/businesses/interview/iv-30/booked');
    await fireEvent.press(screen.getByTestId('fu-call'));
    await waitFor(() => screen.getByTestId('fu-answer-no_change_needed'));
    expect(screen.getByTestId('fu-answer-no_change_needed')).toHaveTextContent('Nothing to change');
    expect(screen.queryByTestId('fu-answer-needs_more_staff')).toBeNull();
  });
});

describe('FA26: the joining date passed before the fee was paid (10 Dec 2026)', () => {
  it('asks for the new joining day and sends it with the answer, so the placement moves', async () => {
    searchParams.current = { id: 't-11' };
    const joinTask = {
      ...task, id: 't-11', code: 'FT-00011', kind: 'joining_date_agree', kindLabel: 'Joining date passed — agree a new date',
      subjectType: 'job_seeker', subjectId: 'js-1', relatedType: 'placement', relatedId: 'pl-5', answers: ['new_date_agreed'], business: null,
      jobSeeker: { id: 'js-1', code: 'JS-00001', firstName: 'Ravi', phoneLast4: '2200' },
    };
    const sent: { url: string; body: unknown }[] = [];
    await renderWithApp(<FollowUpScreen />, {
      signedInAs: kiran,
      route: (url, init) => {
        if (url.endsWith('/field-work/follow-ups/t-11')) return { status: 200, body: joinTask };
        if (url.endsWith('/calls') && init.method === 'POST') return { status: 201, body: { callRecordId: 'c-9' } };
        if (url.endsWith('/calls/c-9')) return { status: 200, body: { id: 'c-9', answered: true, providerStatus: 'answered' } };
        if (url.endsWith('/follow-up-tasks/t-11/complete')) {
          sent.push({ url, body: JSON.parse(String(init.body)) });
          return { status: 201, body: {} };
        }
        return undefined;
      },
    });
    await waitFor(() => screen.getByTestId('fu-card'));
    await fireEvent.press(screen.getByTestId('fu-call'));
    await waitFor(() => screen.getByTestId('fu-answer-new_date_agreed'));
    await fireEvent.press(screen.getByTestId('fu-answer-new_date_agreed'));
    // The day must be picked before Done works.
    expect(screen.getByTestId('fu-complete')).toBeDisabled();
    const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
    await fireEvent.press(screen.getByTestId('fu-new-date'));
    await fireEvent.press(screen.getByTestId(`fu-new-date-day-${today}`));
    expect(screen.getByTestId('fu-complete')).toBeEnabled();
    await fireEvent.press(screen.getByTestId('fu-complete'));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({ callRecordId: 'c-9', answer: 'new_date_agreed', newJoiningDate: today });
  });
});

describe('FA26: both said Interested in the Laboura app', () => {
  it('says what to do, shows the vacancy, and offers its two answers after the call', async () => {
    searchParams.current = { id: 't-12' };
    const mutualTask = {
      ...task, id: 't-12', code: 'FT-00012', kind: 'mutual_interest', kindLabel: 'Both said Interested: call both and fix the interview',
      subjectType: 'job_seeker', subjectId: 'js-1', relatedType: 'vacancy', relatedId: 'vac-5', answers: ['interview_booked', 'not_going_ahead'], business: null,
      jobSeeker: { id: 'js-1', code: 'JS-00001', firstName: 'Ravi', phoneLast4: '2200' }, note: 'VC-00005, Cook',
    };
    await renderWithApp(<FollowUpScreen />, {
      signedInAs: kiran,
      route: (url, init) => {
        if (url.endsWith('/field-work/follow-ups/t-12')) return { status: 200, body: mutualTask };
        if (url.endsWith('/calls') && init.method === 'POST') return { status: 201, body: { callRecordId: 'c-10' } };
        if (url.endsWith('/calls/c-10')) return { status: 200, body: { id: 'c-10', answered: true, providerStatus: 'answered' } };
        return undefined;
      },
    });
    expect(await screen.findByTestId('fu-mutual-interest')).toHaveTextContent(/Call both and book the interview/);
    expect(screen.getByTestId('fu-mutual-interest-note')).toHaveTextContent('VC-00005, Cook');
    await fireEvent.press(screen.getByTestId('fu-call'));
    await waitFor(() => screen.getByTestId('fu-answer-interview_booked'));
    expect(screen.getByTestId('fu-answer-interview_booked')).toHaveTextContent('Interview booked');
    expect(screen.getByTestId('fu-answer-not_going_ahead')).toHaveTextContent('Not going ahead');
  });
});
