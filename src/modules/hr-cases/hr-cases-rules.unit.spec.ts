import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { HrDisciplineController } from './hr-discipline.controller';
import { HrGrievanceController } from './hr-grievance.controller';
import { PoshCommitteeController, PoshController } from './posh.controller';
import { PoshCommitteeGuard } from './posh-committee.guard';

const dir = __dirname;
const sources = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'));
const read = (f: string) => readFileSync(join(dir, f), 'utf8');

describe('HR cases code rules', () => {
  it('holds every time limit in hr-case-limits.ts only, marked for the lawyer', () => {
    const limits = read('hr-case-limits.ts');
    expect(limits).toMatch(/LAWYER TO CONFIRM/);
    for (const name of ['SHOW_CAUSE_REPLY_DAYS', 'HEARING_NOTICE_DAYS', 'APPEAL_WINDOW_DAYS', 'GRIEVANCE_RESPONSE_DAYS', 'POSH_INQUIRY_DAYS']) {
      expect(limits).toMatch(new RegExp(`export const ${name} = \\d+;`));
    }
    for (const file of sources.filter((f) => f !== 'hr-case-limits.ts')) {
      // No "= 3 days" style constant and no day arithmetic outside the limits file.
      expect([file, /_DAYS\s*=\s*\d/.test(read(file))]).toEqual([file, false]);
      expect([file, /addDays\([^)]*,\s*\d+\)/.test(read(file))]).toEqual([file, false]);
      expect([file, /\*\s*24\s*\*\s*3600/.test(read(file))]).toEqual([file, false]);
    }
  });

  it('reads the clock only in controllers: services and rules take `now`', () => {
    for (const file of sources.filter((f) => !f.endsWith('.controller.ts'))) {
      const code = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect([file, /new Date\(\)|Date\.now\(\)/.test(code)]).toEqual([file, false]);
    }
  });

  it('puts the login and role guards on every case controller, and the committee guard on the POSH log', () => {
    const guards = (c: unknown) => Reflect.getMetadata(GUARDS_METADATA, c as object) as unknown[];
    for (const c of [HrDisciplineController, HrGrievanceController, PoshController, PoshCommitteeController]) {
      expect(guards(c)).toEqual(expect.arrayContaining([JwtAuthGuard, RbacGuard]));
    }
    expect(guards(PoshController)).toContain(PoshCommitteeGuard);
    expect(guards(PoshController)).toEqual([JwtAuthGuard, RbacGuard, PoshCommitteeGuard]);
    // Discipline and grievances never carry the committee guard: they are HR's, not the committee's.
    expect(guards(HrDisciplineController)).not.toContain(PoshCommitteeGuard);
    expect(guards(HrGrievanceController)).not.toContain(PoshCommitteeGuard);
  });
});
