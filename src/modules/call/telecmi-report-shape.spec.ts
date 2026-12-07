import { teleCmiReportShape } from './call.service';

describe('teleCmiReportShape', () => {
  it('keeps names and harmless values only', () => {
    const shape = teleCmiReportShape({
      type: 'cdr',
      direction: 'outbound',
      status: 'answered',
      answeredsec: 28,
      billedsec: 41,
      from: '917948567016',
      to: '918951553531',
      cmiuuid: 'abc-123',
      user: '5003_33339475',
      filename: 'x.mp3',
      'bad key!': 'y',
    });
    expect(shape).toContain('type=cdr');
    expect(shape).toContain('direction=outbound');
    expect(shape).toContain('status=answered');
    expect(shape).toContain('answeredsec=28');
    expect(shape).toContain('billedsec=41');
    for (const secret of ['917948567016', '918951553531', 'abc-123', '5003_33339475', 'x.mp3', 'bad key']) expect(shape).not.toContain(secret);
    expect(shape).toContain('from');
    expect(shape).toContain('cmiuuid');
  });
});
