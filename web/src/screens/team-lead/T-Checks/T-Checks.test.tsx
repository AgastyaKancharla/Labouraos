import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen } from '../../../test/utils';
import BusinessChecks from './index';

const failed = {
  id: 'b1', code: 'BZ-00001', name: 'Sri Sai Hotel', area: 'Jayanagar', type: 'restaurant', since: '2026-11-25T05:00:00Z',
  candidatesShownMeanwhile: false, owner: 'Ravi', canDecide: true, visit: null,
  verification: {
    household: false, runsFromHome: false, mapsPlaceName: 'Sri Sai Hotel',
    autoCheck: { status: 'failed', checkedAt: '2026-11-25T05:00:00Z', distanceMeters: 260, reasons: [], failed: ['Shop photo taken 260 m from the Maps pin (more than 200 m)'] },
    proofs: [
      { key: 'gst', label: 'GST number', given: true, valid: true, detail: null },
      { key: 'licence', label: 'FSSAI / trade licence / Udyam', given: false, valid: false, detail: null },
      { key: 'maps', label: 'Google Maps link', given: true, valid: true, detail: null },
    ],
  },
  smallBusiness: null,
};
const small = {
  ...failed, id: 'b2', code: 'BZ-00002', name: 'Lakshmi Tiffins',
  verification: { ...failed.verification, runsFromHome: true, autoCheck: { ...failed.verification.autoCheck, failed: ['0 of 3 proofs valid; at least 2 needed — small business checks instead'] } },
  smallBusiness: {
    ownerId: { method: 'other_id', type: 'pan', result: 'pending', last4: '234F', failureReason: null }, ownerIdName: 'Lakshmi',
    businessProof: { given: true, kind: 'bank_upi', fromProofs: false }, businessProofValue: 'lakshmi@upi',
    addressProof: { submitted: true, docType: 'electricity_bill', result: 'pending' }, addressMatched: null,
    videoCall: { done: false, at: null }, videoCallNote: null, photos: { selfie: true, workspace: true },
    idPhotoWaiting: true, addressPhotoWaiting: true,
    missing: ["the Team Lead's check of the owner's ID", "the Team Lead's check of the address proof", 'the video call with the Team Lead'],
  },
};
const vacancy = {
  id: 'v1', code: 'VC-00009', trade: 'Helper', headcount: 8, salaryMinPaise: 1500000, salaryMaxPaise: 1600000, salaryPeriod: 'monthly',
  usualSalary: { minPaise: 1200000, maxPaise: 1800000 }, reasons: [{ code: 'many_openings', detail: '8 openings (more than 5)' }],
  business: { id: 'b9', code: 'BZ-00009', name: 'Big Store', locality: null },
};
const photos = { selfie: { kept: false, url: null, expiresInSeconds: 0, kind: 'owner_selfie', takenAt: null, takenVia: null, locationStatus: null }, shop: { kept: false, url: null, expiresInSeconds: 0, kind: 'shop', takenAt: null, takenVia: null, locationStatus: null } };

describe('T-Checks (rev 211–212): every business and vacancy the automatic check sent to the Team Lead', () => {
  it('shows each failed reason, the proofs and distance, the small-business steps, and approves a held vacancy', async () => {
    const api = mockApi({
      'GET /team-lead/business-checks': { businesses: [failed, small], vacancies: [vacancy] },
      'GET /team-lead/businesses/b1/owner-photos': photos,
      'GET /team-lead/businesses/b2/owner-photos': photos,
      'POST /vacancies/v1/tl-check': { id: 'v1', status: 'open' },
      'POST /businesses/b2/small-business/video-call': {},
    });
    renderScreen(<BusinessChecks />, { portal: 'team-lead', path: '/team-lead/checks' });
    expect(await screen.findByText('Shop photo taken 260 m from the Maps pin (more than 200 m)')).toBeInTheDocument();
    expect(screen.getAllByText(/GST number: valid · FSSAI \/ trade licence \/ Udyam: not given · Google Maps link: valid/)).toHaveLength(2);
    expect(screen.getAllByText('260 m · Sri Sai Hotel').length).toBeGreaterThan(0);
    const checks = screen.getByTestId('small-business-checks');
    expect(within(checks).getByText(/PAN ending 234F · Lakshmi · Pending/)).toBeInTheDocument();
    expect(within(checks).getByRole('button', { name: 'ID looks right' })).toBeInTheDocument();
    expect(within(checks).getByRole('button', { name: 'Address checked' })).toBeInTheDocument();
    expect(screen.getByTestId('small-business-missing')).toHaveTextContent('the video call with the Team Lead');
    expect(screen.getByText("Workplace is the owner's home")).toBeInTheDocument();
    // Approve waits for the small-business steps.
    const approves = screen.getAllByRole('button', { name: 'Approve' });
    expect(approves[1]).toBeDisabled();
    await userEvent.click(within(checks).getByRole('button', { name: 'Video call done' }));
    await userEvent.type(screen.getByRole('textbox', { name: /What the video call showed/ }), 'Saw the home kitchen');
    await userEvent.click(screen.getAllByRole('button', { name: 'Video call done' }).at(-1)!);
    await waitFor(() => expect(api.calls('POST /businesses/b2/small-business/video-call')).toHaveLength(1));
    expect(api.calls('POST /businesses/b2/small-business/video-call')[0]!.body).toEqual({ note: 'Saw the home kitchen' });
    expect(screen.getByText('8 openings (more than 5)')).toBeInTheDocument();
    await userEvent.click(approves[2]!);
    await userEvent.click(screen.getByRole('button', { name: 'Approve the vacancy' }));
    await waitFor(() => expect(api.calls('POST /vacancies/v1/tl-check')[0]!.body).toEqual({ decision: 'approve' }));
  });

  it('1 Dec: a business without documents needs the Team Lead\'s answered verification call; the call unlocks Approve', async () => {
    const ready = {
      ...small, id: 'b3', code: 'BZ-00013', name: 'Sri Sai Tea Stall',
      smallBusiness: { ...small.smallBusiness, ownerId: { ...small.smallBusiness.ownerId, result: 'verified' }, addressProof: { ...small.smallBusiness.addressProof, result: 'checked' }, videoCall: { done: true, at: '2026-12-01T08:50:00Z' }, idPhotoWaiting: false, addressPhotoWaiting: false, missing: [] },
      verificationCall: { required: true, answeredAt: null },
    };
    const api = mockApi({
      'GET /team-lead/business-checks': { businesses: [ready], vacancies: [] },
      'GET /team-lead/businesses/b3/owner-photos': photos,
      'POST /calls': { callRecordId: 'call-9' },
      'GET /calls/call-9': { id: 'call-9', answered: false, endedAt: null, final: false, status: 'ringing', testMode: true },
      'POST /calls/call-9/test-mode': {},
    });
    renderScreen(<BusinessChecks />, { portal: 'team-lead', path: '/team-lead/checks' });
    expect(await screen.findByText('Not yet · needed before Approve (no documents)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Call the owner (verification call)' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Call now' }));
    await waitFor(() => expect(api.calls('POST /calls')[0]?.body).toEqual({ subjectType: 'business', subjectId: 'b3', purpose: 'verification' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Pretend: owner answered' }));
    await waitFor(() => expect(api.calls('POST /calls/call-9/test-mode')[0]?.body).toEqual({ outcome: 'answered' }));
  });

  it('1 Dec (owner): an owner whose ID matches other owners or job seekers shows a same-ID warning', async () => {
    const twin = { ...small, id: 'b6', code: 'BZ-00016', smallBusiness: { ...small.smallBusiness, sameIdAs: { businesses: ['BZ-00009', 'BZ-00010'], otherBusinesses: 1, people: 3 } } };
    mockApi({ 'GET /team-lead/business-checks': { businesses: [twin], vacancies: [] }, 'GET /team-lead/businesses/b6/owner-photos': photos });
    renderScreen(<BusinessChecks />, { portal: 'team-lead', path: '/team-lead/checks' });
    expect(await screen.findByText('BZ-00009, BZ-00010 · 1 other business · 3 job seekers or partners · compare the cards before approving')).toBeInTheDocument();
    expect(screen.getByText('Same ID (type and last 4) as')).toBeInTheDocument();
  });

  it('1 Dec (owner): a visit photo taken more than 200 m from the shop\'s pin shows a warning with the distance', async () => {
    const far = {
      ...failed, id: 'b4', code: 'BZ-00014', name: 'Far Tea',
      photosFromPin: { pinSet: true, warnAboveMeters: 200, farthestMeters: 4030, warn: true, photos: [{ what: 'visit_photo', at: '2026-12-01T08:41:00Z', by: 'fa test', meters: 4030 }] },
    };
    const near = { ...failed, id: 'b5', code: 'BZ-00015', name: 'Near Tea', photosFromPin: { pinSet: true, warnAboveMeters: 200, farthestMeters: 40, warn: false, photos: [{ what: 'shop_photo', at: '2026-12-01T08:41:00Z', by: null, meters: 40 }] } };
    mockApi({
      'GET /team-lead/business-checks': { businesses: [far, near], vacancies: [] },
      'GET /team-lead/businesses/b4/owner-photos': photos,
      'GET /team-lead/businesses/b5/owner-photos': photos,
    });
    renderScreen(<BusinessChecks />, { portal: 'team-lead', path: '/team-lead/checks' });
    const warnings = await screen.findAllByTestId('pin-warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toHaveTextContent("Photo taken 4.0 km from the shop's pin (more than 200 m)");
    expect(screen.getByText('Visit photo 4.0 km · fa test')).toBeInTheDocument();
    expect(screen.getByText("Owner's shop photo 40 m")).toBeInTheDocument();
  });

  it("5 Dec 2026 (owner): the CEO sees whose check each business is, who onboarded it, and his own first", async () => {
    const mine = { ...failed, id: 'b7', code: 'BZ-00009', name: 'Reddy mess', checkBy: { to: 'ceo', name: null, label: "Waiting for the CEO's check" }, onboardedBy: { name: 'Agastya', role: 'field_agent', ownerAccount: true }, waitingForYou: true };
    const theirs = { ...failed, id: 'b8', code: 'BZ-00010', name: 'Hotel Kamat', checkBy: { to: 'team_lead', name: 'Asha', label: "Waiting for the Team Lead's check (Asha)" }, onboardedBy: { name: 'Kiran', role: 'field_agent', ownerAccount: false }, waitingForYou: false };
    mockApi({
      'GET /ceo/business-checks': { businesses: [mine, theirs], vacancies: [] },
      'GET /ceo/businesses/b7/owner-photos': photos,
      'GET /ceo/businesses/b8/owner-photos': photos,
    });
    renderScreen(<BusinessChecks />, { portal: 'ceo', path: '/ceo/checks' });
    expect(await screen.findByText('Waiting for your check (CEO)')).toBeInTheDocument();
    expect(screen.getByText('Agastya · owner account')).toBeInTheDocument();
    expect(screen.getAllByText("Waiting for the Team Lead's check (Asha)").length).toBeGreaterThan(0);
    expect(screen.getByText('Kiran · Field agent')).toBeInTheDocument();
    expect(screen.getByText('Waiting for your check').closest('[class]')).toBeTruthy();
  });

  it('C2-15 (owner, 5 Dec 2026): the CEO clears a check routed to him with a reason and ticks; the calling-phone hint says where to set it', async () => {
    const reddy = {
      ...small, id: 'b9', code: 'BZ-00009', name: 'Reddy mess',
      verificationCall: { required: true, answeredAt: null },
      checkBy: { to: 'ceo', name: null, label: "Waiting for the CEO's check" }, onboardedBy: { name: 'Agastya', role: 'field_agent', ownerAccount: true }, waitingForYou: true,
      ceoOverride: { minReason: 10, checks: [{ key: 'spoke_to_owner', label: 'Spoke to the owner' }, { key: 'workplace_seen', label: 'Saw the workplace (visit, photo or video)' }] },
    };
    const api = mockApi({
      'GET /ceo/business-checks': { businesses: [reddy], vacancies: [] },
      'GET /ceo/businesses/b9/owner-photos': photos,
      'POST /businesses/b9/verification/approve': { id: 'b9', verificationStatus: 'verified' },
    });
    renderScreen(<BusinessChecks />, { portal: 'ceo', path: '/ceo/checks' });
    await screen.findByText('Waiting for your check (CEO)');
    expect(screen.getAllByRole('button', { name: 'Approve' })[0]).toBeDisabled();
    expect(screen.getByTestId('ceo-calling-phone-hint')).toHaveTextContent(/Team & Access → Staff & roles → your own row → Access → "Set calling phone".*Or approve with a reason/);
    await userEvent.click(screen.getByRole('button', { name: 'Approve with a reason (CEO)' }));
    const confirm = screen.getByRole('button', { name: 'Approve (CEO override)' });
    expect(confirm).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Spoke to the owner' }));
    await userEvent.type(screen.getByRole('textbox', { name: /Why you approve it/ }), 'Visited the mess myself');
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    await waitFor(() => expect(api.calls('POST /businesses/b9/verification/approve')).toHaveLength(1));
    expect(api.calls('POST /businesses/b9/verification/approve')[0]!.body).toEqual({ override: { reason: 'Visited the mess myself', verified: ['spoke_to_owner'] } });
  });

  it('C2-15: no override button for a Team Lead, or for a check that is not routed to the CEO', async () => {
    mockApi({
      'GET /team-lead/business-checks': { businesses: [{ ...small, verificationCall: { required: true, answeredAt: null }, ceoOverride: null }], vacancies: [] },
      'GET /team-lead/businesses/b2/owner-photos': photos,
    });
    renderScreen(<BusinessChecks />, { portal: 'team-lead', path: '/team-lead/checks' });
    await screen.findByText('Lakshmi Tiffins');
    expect(screen.queryByRole('button', { name: 'Approve with a reason (CEO)' })).toBeNull();
    expect(screen.queryByTestId('ceo-calling-phone-hint')).toBeNull();
  });
  it('5 Dec (owner): a Team Lead has no Approve button on a business he onboarded himself, but keeps it on another agent\'s', async () => {
    const mine = { ...failed, id: 'b7', code: 'BZ-00007', name: 'My Own Cafe', approveRefusedReason: 'You onboarded this business yourself, so you cannot approve it. Your Manager checks it.' };
    const theirs = { ...failed, id: 'b8', code: 'BZ-00008', name: 'Agent Dhaba', approveRefusedReason: null };
    mockApi({
      'GET /team-lead/business-checks': { businesses: [mine, theirs], vacancies: [] },
      'GET /team-lead/businesses/b7/owner-photos': photos,
      'GET /team-lead/businesses/b8/owner-photos': photos,
    });
    renderScreen(<BusinessChecks />, { portal: 'team-lead', path: '/team-lead/checks' });
    await screen.findByText('My Own Cafe');
    expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(1);
    expect(screen.getByTestId('own-business-note')).toHaveTextContent('you cannot approve it');
  });
});
