import { RequestBellsService } from './request-bells.service';

/** 5 Dec (Team Lead plan M-8 / S-11): the Team Lead whose decision a Manager overturned is told. */
describe('RequestBellsService.decisionOverturned', () => {
  const people: Record<string, { id: string; name: string; code: string; role: string; status: string }> = {
    tl: { id: 'tl', name: 'Ravi Shankar', code: 'TL-0003', role: 'team_lead', status: 'active' },
    mg: { id: 'mg', name: 'Priya Sharma', code: 'MGR-0002', role: 'manager', status: 'active' },
    gone: { id: 'gone', name: 'Old Lead', code: 'TL-0009', role: 'team_lead', status: 'inactive' },
  };
  function make() {
    const open = jest.fn().mockResolvedValue(undefined);
    const service = new RequestBellsService(
      {} as never,
      { open, now: () => new Date('2026-12-05T06:00:00Z') } as never,
      { directory: async () => ({ get: (id: string | null | undefined) => (id ? people[id] ?? null : null) }), registerRequestSource: () => undefined } as never,
    );
    return { service, open };
  }
  const input = { ref: 'leave.l1', kindTitle: 'Planned leave', about: 'Sneha K', overturnedById: 'mg', newStatus: 'rejected', reason: 'Two others are off' };

  it('rings the Team Lead who decided, linking to the request, with who changed it and why', async () => {
    const { service, open } = make();
    expect(await service.decisionOverturned({ ...input, deciderId: 'tl' })).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    const draft = open.mock.calls[0][0];
    expect(draft).toMatchObject({
      recipientStaffId: 'tl',
      kind: 'request_decided',
      title: 'Your decision was changed: planned leave · Sneha K is now rejected',
      body: 'By Priya Sharma (MGR-0002) · "Two others are off"',
      link: '/team-lead/requests/leave.l1',
      subjectType: 'request_overturned',
      subjectId: 'leave.l1',
      once: true,
    });
  });

  it('rings nobody when the decider is the one overturning, unknown, or no longer active', async () => {
    const { service, open } = make();
    expect(await service.decisionOverturned({ ...input, deciderId: 'mg' })).toBe(false);
    expect(await service.decisionOverturned({ ...input, deciderId: null })).toBe(false);
    expect(await service.decisionOverturned({ ...input, deciderId: 'gone' })).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });
});
