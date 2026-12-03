import { placementsExportFileName } from './dto/export-placements.dto';

describe('placements CSV file name is dated with the day in India', () => {
  it('at 00:10 IST on 4 Dec (UTC still 3 Dec) the file is dated 4 Dec', () => {
    expect(placementsExportFileName(new Date('2026-12-03T18:40:00Z'))).toBe('placements-export-2026-12-04.csv');
  });

  it('at 23:55 IST on 3 Dec it is still 3 Dec', () => {
    expect(placementsExportFileName(new Date('2026-12-03T18:25:00Z'))).toBe('placements-export-2026-12-03.csv');
  });
});
