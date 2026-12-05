import { BadRequestException } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import {
  EXPORT_PAGE_SIZE,
  LIST_EXPORT_ACTION,
  ListExportAuditInterceptor,
  exportAuditFilters,
  exportListName,
  isListDownload,
  rowsInAnswer,
} from './export-audit';
import { AuditController } from './audit.controller';
import { ROLES_METADATA_KEY } from '../rbac/roles.decorator';
import { exportPeriodDate } from '../../modules/placement/placement.service';
import { formatPlacementsCsv, placementStatusWords } from '../../modules/placement/dto/export-placements.dto';
import { MonthEndService } from '../../modules/finance/month-end.service';
import { CeoMoneyService } from '../../modules/ceo-portal/ceo-money.service';

/** CEO export check 5 Dec 2026 (docs/testing/ceo-export-fixes-5dec.md). */
describe('D5: every list download is audit-logged', () => {
  it('a 500+ row page of a list is a download; a screen page is not', () => {
    expect(isListDownload('GET', { pageSize: '5000' })).toBe(true);
    expect(isListDownload('GET', { pageSize: String(EXPORT_PAGE_SIZE) })).toBe(true);
    expect(isListDownload('GET', { pageSize: '25' })).toBe(false);
    expect(isListDownload('GET', {})).toBe(false);
    expect(isListDownload('POST', { pageSize: '5000' })).toBe(false);
  });

  it('keeps the filters but never typed text or a full number', () => {
    expect(exportAuditFilters({ page: '1', pageSize: '5000', status: 'active', search: 'Lakshmi 8328444057', fromDate: '2026-11-30T18:30:00.000Z', trade: '9876543210' })).toEqual({
      status: 'active',
      search: '(typed text)',
      fromDate: '2026-11-30T18:30:00.000Z',
      trade: '…3210',
    });
    expect(exportListName('/ceo/job-seekers?search=x&pageSize=5000')).toBe('/ceo/job-seekers');
    expect(rowsInAnswer({ rows: [1, 2, 3], total: 3 })).toBe(3);
    expect(rowsInAnswer([1, 2])).toBe(2);
    expect(rowsInAnswer({ ok: true })).toBeNull();
  });

  it('the server writes one audit row for a list download: who, which list, filters, rows', async () => {
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const interceptor = new ListExportAuditInterceptor(audit as never, { getAllAndOverride: () => false } as never);
    const req = { method: 'GET', query: { pageSize: '5000', page: '1', status: 'active', search: 'Ravi' }, originalUrl: '/ceo/job-seekers?pageSize=5000&page=1&status=active&search=Ravi', user: { sub: 'ceo-1', role: 'ceo' } };
    const context = { getType: () => 'http', getHandler: () => undefined, getClass: () => undefined, switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({ getHeader: () => undefined }) }) } as never;
    await lastValueFrom(interceptor.intercept(context, { handle: () => of({ rows: [{}, {}], total: 2 }) }));
    expect(audit.log).toHaveBeenCalledTimes(1);
    expect(audit.log.mock.calls[0][0]).toMatchObject({
      actorId: 'ceo-1',
      action: LIST_EXPORT_ACTION,
      entityCode: '/ceo/job-seekers',
      after: { list: '/ceo/job-seekers', filters: { status: 'active', search: '(typed text)' }, rows: 2 },
    });
    // A normal screen page writes nothing.
    audit.log.mockClear();
    req.query = { pageSize: '25', page: '1', status: '', search: '' };
    await lastValueFrom(interceptor.intercept(context, { handle: () => of({ rows: [], total: 0 }) }));
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('a file built on the screen is logged by POST /audit-logs/exports: list, filters, rows — no file name', async () => {
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const controller = new AuditController(audit as never, {} as never, {} as never);
    const req = { user: { sub: 'fin-1', role: 'finance' } } as never;
    await expect(controller.logExport(req, { list: '/finance/salaries?month=2026-11', rows: 6, filters: { month: '2026-11', search: 'Asha' } })).resolves.toEqual({ logged: true });
    expect(audit.log.mock.calls[0][0]).toMatchObject({
      actorId: 'fin-1',
      action: LIST_EXPORT_ACTION,
      entityCode: '/finance/salaries',
      after: { list: '/finance/salaries', rows: 6, filters: { month: '2026-11', search: '(typed text)' }, by: 'screen' },
    });
    // A file name (it could carry a person's name) is never accepted or stored (Codex on #282).
    await controller.logExport(req, { list: '/ceo/team/salaries', file: 'Lakshmi 8328444057.csv' } as never);
    expect(JSON.stringify(audit.log.mock.calls[1][0])).not.toContain('Lakshmi');
    expect(JSON.stringify(audit.log.mock.calls[1][0])).not.toContain('8328444057');
    await expect(controller.logExport(req, { list: 'Lakshmi.csv' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.logExport(req, {})).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a file the server makes (attachment / CSV) and a marked export route are logged by the server (Codex on #282)', async () => {
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(false) };
    const interceptor = new ListExportAuditInterceptor(audit as never, reflector as never);
    const headers: Record<string, string> = { 'Content-Disposition': 'attachment; filename="placements-export-2026-12-05.csv"', 'Content-Type': 'text/csv' };
    const req = { method: 'GET', query: { from: '2026-12-04T18:30:00.000Z' }, originalUrl: '/placements/export?from=2026-12-04T18:30:00.000Z', user: { sub: 'ceo-1', role: 'ceo' } };
    const context = {
      getType: () => 'http',
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({ getHeader: (k: string) => headers[k] }) }),
    } as never;
    await lastValueFrom(interceptor.intercept(context, { handle: () => of('Placement Code,Status\nPL-1,Working\nPL-2,Working') }));
    expect(audit.log.mock.calls[0][0]).toMatchObject({ entityCode: '/placements/export', after: { rows: 2, kind: 'file', filters: { from: '2026-12-04T18:30:00.000Z' } } });

    // The JSON answer of a route marked @AuditedExport() (what the screen turns into a file).
    delete headers['Content-Disposition'];
    delete headers['Content-Type'];
    reflector.getAllAndOverride.mockReturnValue(true);
    await lastValueFrom(interceptor.intercept(context, { handle: () => of([{}, {}, {}]) }));
    expect(audit.log.mock.calls[1][0]).toMatchObject({ after: { rows: 3, kind: 'export' } });

    // An ordinary small answer: nothing.
    reflector.getAllAndOverride.mockReturnValue(false);
    await lastValueFrom(interceptor.intercept(context, { handle: () => of({ rows: [] }) }));
    expect(audit.log).toHaveBeenCalledTimes(2);
  });

  it('only the CEO, Managers and Finance may report an export (nobody below Manager exports lists)', () => {
    const found = Reflect.getMetadata(ROLES_METADATA_KEY, AuditController.prototype.logExport) as string[];
    expect(found).toEqual(['ceo', 'manager', 'finance']);
    expect(found).not.toContain('team_lead');
    expect(found).not.toContain('call_agent');
  });
});

describe('D2: the government placement export follows the period and reads in words', () => {
  it('a period end must be a date (an invalid one used to match everything)', () => {
    expect(exportPeriodDate('2026-12-04T18:30:00.000Z', 'from')?.toISOString()).toBe('2026-12-04T18:30:00.000Z');
    expect(exportPeriodDate(undefined, 'from')).toBeNull();
    expect(exportPeriodDate('', 'to')).toBeNull();
    expect(() => exportPeriodDate('not-a-date', 'to')).toThrow(BadRequestException);
  });

  it('status is in words in the server CSV', () => {
    expect(placementStatusWords('confirmed')).toBe('Fee paid, joining confirmed');
    expect(placementStatusWords('active')).toBe('Working');
    const csv = formatPlacementsCsv([
      { placementCode: 'PL-00001', joinedDate: '2026-12-01', dropoutDate: '', tradeSkill: 'Cook', candidateCode: 'JS-1', employerCode: 'BZ-1', employerName: 'Mess', monthlySalaryINR: 25000, placementFeeINR: 12500, status: 'active', locality: 'JP Nagar', city: 'Bengaluru' },
    ]);
    expect(csv.split('\n')[1]).toContain(',Working,');
  });
});

describe('D11: the month-end CSV keeps the checklist in its own block', () => {
  it('money actions under the money header, then a blank line and Checklist / Status / Detail', async () => {
    const view = {
      month: '2026-11',
      actions: [{ at: '2026-11-30T10:00:00.000Z', doneBy: { name: 'Finance', role: 'finance' }, what: 'Refund paid', record: 'JS-00007', amountPaise: 49900, proof: 'UTR 123', approvedByCeo: false, mark: null }],
      checklist: [{ label: 'Bank day closed', ok: true, detail: 'Every day of the month is closed' }],
    };
    const out = await MonthEndService.prototype.reviewCsv.call({ review: async () => view } as never, '2026-11');
    const lines = out.csv.trim().split('\n');
    expect(lines[0]).toBe('Date,Done by,Role,What,Record,Amount (Rs),Proof,Approval,CEO review');
    expect(lines[2]).toBe('');
    expect(lines[3]).toBe('Checklist,Status,Detail');
    expect(lines[4]).toBe('Bank day closed,Done,Every day of the month is closed');
  });
});

describe('Referrals: the fraud card counts the partners the "Name mismatch" pill shows', () => {
  it('an ID name mismatch with no payout flag still counts', async () => {
    const partner = (id: string, nameMatches: boolean | null) => ({
      id, code: id, name: 'P', phone: '9000000000', type: 'individual', individualRole: null, partnerBusinessType: null, locality: null, createdAt: new Date('2026-11-29T00:00:00.000Z'),
      jobSeekers: [], payments: [], identityVerifications: [{ status: 'verified', nameMatches }],
    });
    const prisma = {
      referral: { findMany: jest.fn().mockResolvedValue([partner('RF-00001', true), partner('RF-00002', false)]), groupBy: jest.fn().mockResolvedValue([{ type: 'individual', _count: { _all: 2 } }]) },
      payoutAccount: { findMany: jest.fn().mockResolvedValue([]) },
      reviewFlag: { groupBy: jest.fn().mockResolvedValue([]) },
    };
    const service = new CeoMoneyService(prisma as never, {} as never);
    const out = await service.referrals({}, { page: 1, pageSize: 25, skip: 0 }, {});
    expect(out.rows.find((r) => r.code === 'RF-00002')?.checks).toBe('name_mismatch');
    expect(out.fraud.nameMismatch).toBe(1);
  });
});
