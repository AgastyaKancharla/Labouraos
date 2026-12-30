import { describe, expect, it } from 'vitest';
import { resultPath, type SearchRow } from '../lib/search/searchApi';
import { portalByKey, screenPath } from './index';

describe('where a person or business opens', () => {
  const agent = portalByKey('call-agent');

  it('a call agent gets the one-page profile for a job seeker and a business', () => {
    expect(screenPath(agent, 'PP-Person', { id: 'JS-00101' })).toBe('/call-agent/people/JS-00101');
    expect(screenPath(agent, 'PP-Business', { id: 'BZ-00005' })).toBe('/call-agent/people/BZ-00005');
    for (const [type, code] of [['job_seeker', 'JS-00101'], ['business', 'BZ-00005']] as const) {
      expect(resultPath(agent, { type, code, openRef: code } as SearchRow)).toBe(`/call-agent/people/${code}`);
    }
  });

  it('the other consoles keep their pages', () => {
    for (const key of ['ceo', 'manager', 'team-lead'] as const) {
      expect(screenPath(portalByKey(key), 'PP-Person', { id: 'JS-1' })).toBe(`/${key}/person/JS-1`);
      expect(screenPath(portalByKey(key), 'PP-Business', { id: 'BZ-1' })).toBe(`/${key}/business-page/BZ-1`);
    }
  });
});
