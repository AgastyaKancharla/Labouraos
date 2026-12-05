import { useQuery } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { api } from '../../../lib/api/client';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { ActionButton, CorrectNameButton } from '../../ceo/_kit/actions';
import ManagerFlags, { whatHappened as managerWhat } from '../../manager/MG-Flags';
import TeamLeadFlags, { whatHappened as leadWhat, type FlagView } from '../T-Flags';
import TeamLeadVisits from '../T-Visits';
import TeamLeadWork from '../T-Work';

/** TL / Manager phase 2 test fixes (5 Dec 2026): screens refresh after an action, plain flag words, small pickers. */

function Rows() {
  const q = useQuery({ queryKey: ['rows'], queryFn: () => api.get<{ rows: string[] }>('/rows') });
  return (
    <div>
      <ul aria-label="Rows">
        {(q.data?.rows ?? []).map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <ActionButton label="Reject" variant="danger" title="Reject it" reason run={() => api.post('/rows/reject', {})} success="Rejected" />
    </div>
  );
}

describe('a screen shows the new state as soon as an action is done', () => {
  it('Reject: the old row is gone before the box closes and a second click decides nothing twice', async () => {
    let rejected = false;
    const mock = mockApi({
      'GET /rows': () => ({ rows: rejected ? [] : ['Waiting request'] }),
      'POST /rows/reject': async () => {
        rejected = true;
        return { ok: true };
      },
    });
    renderScreen(<Rows />, { path: '/x' });
    expect(await screen.findByText('Waiting request')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'No proof');
    const confirm = within(dialog).getByRole('button', { name: 'Reject it' });
    // Two quick clicks: only one decision goes out.
    await userEvent.dblClick(confirm);
    await waitFor(() => expect(screen.queryByText('Waiting request')).toBeNull());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mock.calls('POST /rows/reject')).toHaveLength(1);
    expect(mock.calls('GET /rows').length).toBeGreaterThanOrEqual(2);
  });

  it('a refused action (already decided by someone else) also reads the screen again', async () => {
    let gone = false;
    const mock = mockApi({
      'GET /rows': () => ({ rows: gone ? [] : ['Waiting request'] }),
      'POST /rows/reject': () => {
        gone = true;
        return { status: 409, body: { statusCode: 409, message: 'This request was just decided', requestId: 'r', timestamp: 'now' } };
      },
    });
    renderScreen(<Rows />, { path: '/x' });
    expect(await screen.findByText('Waiting request')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'No proof');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject it' }));
    await waitFor(() => expect(screen.queryByText('Waiting request')).toBeNull());
    expect(mock.calls('GET /rows').length).toBeGreaterThanOrEqual(2);
  });

  it('Correct the name: the page reads the job seeker again (heading and History) after the save', async () => {
    let name = 'TEST Ramesh';
    function Heading() {
      const q = useQuery({ queryKey: ['js'], queryFn: () => api.get<{ name: string }>('/js') });
      return (
        <div>
          <h1>{q.data?.name}</h1>
          {q.data && <CorrectNameButton jobSeekerId="j1" currentName={q.data.name} />}
        </div>
      );
    }
    const mock = mockApi({
      'GET /js': () => ({ name }),
      'PATCH /job-seekers/j1': ({ body }: { body: unknown }) => {
        name = (body as { name: string }).name;
        return { ok: true };
      },
    });
    renderScreen(<Heading />, { path: '/x' });
    await screen.findByRole('heading', { name: 'TEST Ramesh' });
    await userEvent.click(screen.getByRole('button', { name: 'Correct the name' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.clear(within(dialog).getByLabelText(/Full name/));
    await userEvent.type(within(dialog).getByLabelText(/Full name/), 'TEST Ramesh K');
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'Spelling on ID');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save the name' }));
    expect(await screen.findByRole('heading', { name: 'TEST Ramesh K' })).toBeInTheDocument();
    expect(mock.calls('PATCH /job-seekers/j1')).toHaveLength(1);
  });
});

describe('flags in plain words', () => {
  const base = { title: 'x', details: {}, summary: null };
  it('names the job seeker, not only the agent, and never shows a raw code word', () => {
    expect(managerWhat({ ...base, kind: 'name_check', details: { reason: 'too_few_words' } })).toBe('too few words');
    expect(managerWhat({ ...base, kind: 'name_check', summary: 'JS-T0006 · Naresh: The name on the Aadhaar is different from the name we registered.' })).toMatch(/JS-T0006/);
    const fv = { id: 'f', code: 'RF-1', kind: 'registration_suspect', title: 'Registration may be fake', subjectType: 'job_seeker', raisedFor: null, details: { note: 'name looks invented' }, status: 'open', raisedAt: '2026-12-05T10:00:00Z', ownerRole: 'manager', owner: null, ceoDecides: false, escalated: null, canResolve: true, canEscalate: true } as FlagView;
    expect(leadWhat({ ...fv, summary: "The Team Lead marked JS-T0006 · Naresh's registration as possibly fake: name looks invented" })).toMatch(/JS-T0006 · Naresh/);
  });

  it('Manager Flags: the About column shows the job seeker with the code and who registered him', async () => {
    mockApi({
      'GET /manager/flags': {
        summary: { open: 1, forCeo: 0, resolvedThisMonth: 0 },
        rows: [
          {
            id: 'f1', code: 'RF-1', kind: 'registration_suspect', title: 'Registration may be fake', subjectType: 'job_seeker', subjectId: 'j6', details: { jobSeekerCode: 'JS-T0006', note: 'name looks invented' },
            raisedAt: '2026-12-05T10:00:00Z', staff: { id: 'ca1', code: 'CA-1', name: 'Can Test', role: 'call_agent' }, about: { type: 'job_seeker', code: 'JS-T0006', name: 'TEST Naresh' },
            summary: "The Team Lead marked JS-T0006 · TEST Naresh's registration as possibly fake: name looks invented", team: 'Team tl', isIntern: false, ownerRole: 'manager', goesToCeo: false, escalated: null, canResolve: true, canEscalate: true,
          },
        ],
      },
      'GET /manager/other-ids': { rows: [] },
    });
    signInAs('manager');
    renderScreen(<ManagerFlags />, { portal: 'manager', path: '/manager/flags' });
    const row = (await screen.findByText('JS-T0006 · TEST Naresh')).closest('tr') as HTMLElement;
    expect(within(row).getByText(/Registered by Can Test/)).toBeInTheDocument();
    expect(within(row).getByText(/marked JS-T0006 · TEST Naresh's registration as possibly fake/)).toBeInTheDocument();
  });

  it('Team Lead Flags: the same About line', async () => {
    mockApi({
      'GET /team-lead/team': { lead: { id: 'staff-tl', code: 'TL-3', name: 'Ravi', role: 'team_lead' }, teamName: 'Team South', manager: null, members: [] },
      'GET /requests/flags': [
        { id: 'f1', code: 'RF-1', kind: 'name_check', title: 'Name check needed', subjectType: 'job_seeker', raisedFor: { id: 'ca1', code: 'CA-1', name: 'Can Test', role: 'call_agent' }, about: { type: 'job_seeker', code: 'JS-T0002', name: 'TEST Sita' }, summary: 'JS-T0002 · TEST Sita: The name on the Aadhaar and the name we registered have fewer than two words in common.', details: { reason: 'too_few_words' }, status: 'open', raisedAt: '2026-12-05T10:00:00Z', ownerRole: 'team_lead', owner: null, ceoDecides: false, escalated: null, canResolve: true, canEscalate: true },
      ],
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadFlags />, { portal: 'team-lead', path: '/team-lead/flags' });
    expect(await screen.findByText('JS-T0002 · TEST Sita', { selector: '.tl-strong' })).toBeInTheDocument();
    expect(screen.queryByText(/too_few_words/)).toBeNull();
  });
});

describe('small pickers', () => {
  it('the visit picker has the chosen agent already selected', async () => {
    mockApi({
      'GET /team-lead/team': { lead: { id: 'staff-tl', code: 'TL-3', name: 'Ravi', role: 'team_lead' }, teamName: 'Team South', manager: null, members: [{ id: 'fa1', code: 'FA-1', name: 'Fa Test', role: 'field_agent' }, { id: 'fa2', code: 'FA-2', name: 'Fa Two', role: 'field_agent' }] },
      'GET /businesses/visit-assignments': [{ id: 'a1', purpose: 'verification', createdAt: '2026-12-05T04:00:00Z', business: { id: 'b1', code: 'BZ-1', name: 'Reddy mess', locality: 'JP Nagar' }, suggestedStaff: { id: 'fa2', name: 'Fa Two' } }],
      'GET /team-lead/visits': { date: '2026-12-05', summary: { visits: 0, toCheck: 0, signedUp: 0 }, rows: [], closedRevisits: [] },
      'GET /field-assignments/open': { assignments: [], agents: [] },
      'GET /team-lead/away-agents': [],
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadVisits />, { portal: 'team-lead', path: '/team-lead/visits', now: new Date('2026-12-05T06:30:00Z') });
    const picker = (await screen.findByLabelText('Assign Reddy mess to')) as HTMLSelectElement;
    expect(picker.value).toBe('fa2');
    expect(screen.getAllByRole('button', { name: 'Assign' })[0]).toBeEnabled();
  });

  it('Move a business: each dropdown has one "Pick a …" placeholder and no extra text row', async () => {
    mockApi({
      'GET /team-lead/team': { lead: { id: 'staff-tl', code: 'TL-3', name: 'Ravi', role: 'team_lead' }, teamName: 'Team South', manager: null, members: [] },
      'GET /team-lead/work': { summary: { stuck: 0, followUpsOverdue: 0, interviewsToday: 0, resultsOverdue: 0 }, stuck: [], interviews: [], businesses: [{ id: 'b1', name: 'Reddy mess', locality: null, accountAgent: { id: 'fa1', name: 'Fa Test' } }], fieldAgents: [{ id: 'fa1', code: 'FA-1', name: 'Fa Test', role: 'field_agent' }], followUpsOverdueList: [] },
      'GET /close-to-refund': { rows: [] },
      'GET /growth/days-to-first-interview': { total: 0, rows: [] },
      'GET /growth/shortage-tasks': [],
      'GET /profile-stuck/list': { rows: [] },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadWork />, { portal: 'team-lead', path: '/team-lead/work', now: new Date('2026-12-05T06:30:00Z') });
    const business = (await screen.findByLabelText('Business')) as HTMLSelectElement;
    await waitFor(() => expect([...business.options].map((o) => o.textContent)).toEqual(['Pick a business', 'Reddy mess (Fa Test)']));
    const agent = screen.getByLabelText('Move to') as HTMLSelectElement;
    expect([...agent.options].map((o) => o.textContent)).toEqual(['Pick a field agent', 'Fa Test']);
  });
});
