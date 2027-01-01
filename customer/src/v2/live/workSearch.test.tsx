import type { Trade } from '@/api/types';
import { findWork, workGroups } from './workSearch';

const work = (name: string, category: string | null, alsoCalled: string[] = []): Trade => ({ id: name, name, salaryMinPaise: 0, salaryMaxPaise: 0, legalMinimumPaise: 0, category, alsoCalled });
const LIST = [work('Gardener', 'Cleaning & facility', ['mali']), work('Dentist', 'Doctors', ['dental doctor', 'bds']), work('Doctor (MBBS)', 'Doctors'), work('Video editor', 'Creative & media', ['reels editor'])];

describe('finding a work', () => {
  it('finds a work by its own name first, then by what people call it, and says which name matched', () => {
    expect(findWork(LIST, 'doctor').map((h) => [h.trade.name, h.by])).toEqual([['Doctor (MBBS)', null], ['Dentist', 'dental doctor']]);
    expect(findWork(LIST, ' Mali ').map((h) => [h.trade.name, h.by])).toEqual([['Gardener', 'mali']]);
    expect(findWork(LIST, 'reels')[0]?.trade.name).toBe('Video editor');
    expect(findWork(LIST, 'zzz')).toEqual([]);
  });

  it('keeps the server order of the groups; a work with no group goes under "Other work"', () => {
    expect(workGroups([...LIST, work('Something', null)]).map((g) => [g.name, g.trades.length])).toEqual([['Cleaning & facility', 1], ['Doctors', 2], ['Creative & media', 1], ['Other work', 1]]);
  });
});
