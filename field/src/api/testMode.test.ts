import { announceTestMode, onTestModeBanner, type TestModeNotice } from './testMode';

describe('Test-mode code and links from API answers', () => {
  const heard: TestModeNotice[] = [];
  let stop: () => void;
  beforeEach(() => {
    heard.length = 0;
    stop = onTestModeBanner((n) => heard.push(n));
  });
  afterEach(() => stop());

  it('reads the code at the top of the answer', () => {
    announceTestMode({ otpRequestId: 'o1', testModeBanner: 'Test mode code: 123456' });
    expect(heard).toEqual([{ code: 'Test mode code: 123456' }]);
  });

  it('29 Nov: reads the owner code inside `confirmation` (POST /vacancies/batch)', () => {
    announceTestMode({ vacancies: [{ id: 'v1' }], confirmation: { otpRequestId: 'o1', testModeBanner: 'Test mode code: 654321' } });
    expect(heard).toEqual([{ code: 'Test mode code: 654321' }]);
  });

  it('says nothing when there is no code or link anywhere', () => {
    announceTestMode({ vacancies: [], confirmation: { error: 'could not send' } });
    expect(heard).toEqual([]);
  });
});
