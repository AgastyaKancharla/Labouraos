import { BadRequestException } from '@nestjs/common';
import { parseRegistrationDecision } from './registration-decision';
import { REJECT_KIND_REQUIRED_MESSAGE } from './other-id.service';
import { OtherIdDecisionHooks } from './other-id-decision-hooks';
import { JobSeekerFlowService } from '../job-seeker/job-seeker-flow.service';

describe('a registration decision (T-Verify and the Manager / CEO fallback)', () => {
  it('ok, fake, not_same and another_id; anything else is 400', () => {
    expect(() => parseRegistrationDecision({ verdict: 'maybe' })).toThrow(BadRequestException);
    expect(() => parseRegistrationDecision(null)).toThrow(BadRequestException);
    expect(parseRegistrationDecision({ verdict: 'ok', samePerson: true, spokeToHim: true, note: ' uses husband\'s surname ' })).toMatchObject({
      verdict: 'ok', checkVerdict: 'ok', flagged: false, note: "uses husband's surname", input: { samePerson: true, spokeToHim: true, reason: "uses husband's surname" },
    });
    expect(parseRegistrationDecision({ verdict: 'another_id' })).toMatchObject({ verdict: 'another_id', flagged: false });
  });

  it('"Fake" needs a note and opens the Manager\'s flag', () => {
    expect(() => parseRegistrationDecision({ verdict: 'fake' })).toThrow('Say what looks fake');
    expect(parseRegistrationDecision({ verdict: 'fake', note: 'Same face as another' })).toMatchObject({ flagged: true, checkVerdict: 'fake' });
  });

  it('"Not the same person": the choice and a reason are required; only "on purpose" is the fake path', () => {
    expect(() => parseRegistrationDecision({ verdict: 'not_same', note: 'Different face' })).toThrow(REJECT_KIND_REQUIRED_MESSAGE);
    expect(() => parseRegistrationDecision({ verdict: 'not_same', rejectKind: 'other', note: 'x' })).toThrow(REJECT_KIND_REQUIRED_MESSAGE);
    expect(() => parseRegistrationDecision({ verdict: 'not_same', rejectKind: 'mistake' })).toThrow('Say why it is not him');
    expect(parseRegistrationDecision({ verdict: 'not_same', rejectKind: 'mistake', note: 'Not sure, different face' })).toMatchObject({ flagged: false, checkVerdict: 'not_verified', input: { rejectKind: 'mistake' } });
    expect(parseRegistrationDecision({ verdict: 'not_same', rejectKind: 'on_purpose', note: "His brother's card" })).toMatchObject({ flagged: true, checkVerdict: 'fake', input: { rejectKind: 'on_purpose' } });
  });
});

describe('"Ask for another ID" follow-up (JobSeekerFlowService)', () => {
  function flow(options: { blocked?: boolean; agentActive?: boolean } = {}) {
    const prisma = {
      jobSeeker: { findUnique: jest.fn(async () => ({ id: 'js-1', code: 'JS-00001', name: 'Kavya Ramesh', assignedStaffId: null, registeredByStaffId: 'agent-1' })) },
      staff: { findUnique: jest.fn(async () => ({ id: 'agent-1', role: 'call_agent', status: options.agentActive === false ? 'inactive' : 'active' })) },
    };
    const consentLinks = {
      latestLinkKind: jest.fn(async () => ({ registrationOnly: true, firstPayment: false })),
      createLink: jest.fn(async () => {
        if (options.blocked) throw new Error('do not call');
        return { sentBy: 'whatsapp' };
      }),
    };
    const notifications = { open: jest.fn(async () => null) };
    const hooks = new OtherIdDecisionHooks();
    const service = new JobSeekerFlowService(prisma as never, {} as never, {} as never, undefined, hooks, consentLinks as never, undefined, notifications as never);
    service.onModuleInit();
    return { service, hooks, consentLinks, notifications };
  }
  const event = { subjectType: 'job_seeker' as const, subjectId: 'js-1', actor: { id: 'tl-1', role: 'team_lead' }, now: new Date('2026-12-04T06:00:00Z') };

  it('sends him his registration link again (existing consent_link message, WhatsApp first) and rings the agent', async () => {
    const { hooks, consentLinks, notifications } = flow();
    expect(await hooks.anotherIdRequested(event)).toEqual({ status: 'sent', reason: 'registration_link' });
    expect(consentLinks.createLink).toHaveBeenCalledWith('js-1', { issuedTo: 'another_id_requested', channel: 'whatsapp', registrationOnly: true, firstPayment: false });
    expect(notifications.open).toHaveBeenCalledWith(expect.objectContaining({ recipientStaffId: 'agent-1', kind: 'agent_reminder', subjectType: 'another_id_request', title: 'Ask Kavya for another ID' }), event.now);
  });

  it('a blocked number sends nothing, but the agent still gets the bell', async () => {
    const { hooks, notifications } = flow({ blocked: true });
    expect(await hooks.anotherIdRequested(event)).toEqual({ status: 'skipped', reason: 'blocked' });
    expect(notifications.open).toHaveBeenCalledTimes(1);
  });
});
