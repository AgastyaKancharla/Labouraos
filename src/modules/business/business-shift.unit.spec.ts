import { MAX_SHIFT_MINUTES, normaliseTime, readShiftInput, shiftCategory, shiftFits, shiftLabel, shiftMinutes, timeLabel, vacancyShiftCategory } from './business-shift';

describe('business shifts (17 Nov): times, day / night, label', () => {
  it('reads times as HH:MM (24-hour, IST)', () => {
    expect(normaliseTime('7:00')).toBe('07:00');
    expect(normaliseTime('7')).toBe('07:00');
    expect(normaliseTime('23:59')).toBe('23:59');
    expect(normaliseTime('7 AM')).toBe('07:00');
    expect(normaliseTime('7:30 pm')).toBe('19:30');
    expect(normaliseTime('12 am')).toBe('00:00');
    expect(normaliseTime('12pm')).toBe('12:00');
    for (const bad of ['24:00', '7:60', '13 pm', '0 am', 'seven', '', null, 7]) expect(normaliseTime(bad)).toBeNull();
  });

  it('checks a shift from a form: a name, a start and an end that differ', () => {
    expect(readShiftInput({ name: '  Morning  shift ', startTime: '7:00', endTime: '15:00' })).toEqual({ value: { name: 'Morning shift', startTime: '07:00', endTime: '15:00' }, errors: [] });
    expect(readShiftInput({ name: '', startTime: '25:00', endTime: '9' }).errors).toEqual(['name', 'startTime']);
    expect(readShiftInput({ name: 'Same', startTime: '09:00', endTime: '09:00' }).errors).toEqual(['endTime']);
    expect(readShiftInput({ name: 'x'.repeat(41), startTime: '09:00', endTime: '17:00' }).errors).toEqual(['name']);
    // 20 Dec: the vacancy form sends only the times; the name is then optional.
    expect(readShiftInput({ startTime: '10:00', endTime: '19:00' }, false, true)).toEqual({ value: { startTime: '10:00', endTime: '19:00' }, errors: [] });
    expect(readShiftInput({ startTime: '10:00', endTime: '19:00' }).errors).toEqual(['name']);
    expect(readShiftInput({ name: 'x'.repeat(41), startTime: '10:00', endTime: '19:00' }, false, true).errors).toEqual(['name']);
    expect(shiftLabel({ name: timeLabel('10:00', '19:00'), startTime: '10:00', endTime: '19:00' })).toBe('10:00 AM–7:00 PM');
    expect(timeLabel('10:00', '19:00')).toBe('10:00 AM – 7:00 PM');
    expect(readShiftInput({ endTime: '18:00' }, true)).toEqual({ value: { endTime: '18:00' }, errors: [] });
  });

  it('is night when at least half of it falls between 22:00 and 06:00 (a shift may run past midnight)', () => {
    expect(shiftCategory('07:00', '15:00')).toBe('day');
    expect(shiftCategory('09:30', '18:30')).toBe('day');
    expect(shiftCategory('14:00', '22:00')).toBe('day');
    expect(shiftCategory('22:00', '06:00')).toBe('night');
    expect(shiftCategory('20:00', '04:00')).toBe('night');
    expect(shiftCategory('18:00', '02:00')).toBe('night');
    expect(shiftCategory('16:00', '00:00')).toBe('day');
  });

  it('labels a shift and gives matching its day / night (older vacancies keep their word)', () => {
    expect(shiftLabel({ name: 'Morning', startTime: '07:00', endTime: '15:00' })).toBe('Morning 7:00 AM–3:00 PM');
    expect(vacancyShiftCategory({ shift: 'Night guard 22:00–06:00', shiftStartTime: '22:00', shiftEndTime: '06:00' })).toBe('night');
    expect(vacancyShiftCategory({ shift: 'Rotational' })).toBe('rotational');
    expect(vacancyShiftCategory({ shift: null })).toBeNull();
  });

  it('25 Dec: a vacancy open to any shift fits everyone who told us a preference', () => {
    for (const preference of ['day', 'night', 'rotational', 'any', 'Day']) expect(shiftFits(preference, 'any')).toBe(true);
    for (const category of ['day', 'night', 'rotational', 'any', null]) expect(shiftFits('any', category)).toBe(true);
    expect(shiftFits('day', 'day')).toBe(true);
    expect(shiftFits('day', 'night')).toBe(false);
    // Rotational includes nights, so it is not offered to a day or a night person.
    expect(shiftFits('day', 'rotational')).toBe(false);
    expect(shiftFits('night', 'rotational')).toBe(false);
    expect(shiftFits('rotational', 'rotational')).toBe(true);
    // Nothing told, or a vacancy without a shift: not a fit by itself.
    expect(shiftFits(null, 'any')).toBe(false);
    expect(shiftFits('day', null)).toBe(false);
  });
});

describe('1 Dec: shift length (an AM/PM slip like 06:30–03:00 is refused)', () => {
  it('counts a shift past midnight and caps at 16 hours', () => {
    expect(shiftMinutes('09:00', '18:00')).toBe(9 * 60);
    expect(shiftMinutes('23:00', '07:00')).toBe(8 * 60);
    expect(shiftMinutes('06:30', '03:00')).toBe(20 * 60 + 30);
    expect(shiftMinutes('06:30', '03:00')).toBeGreaterThan(MAX_SHIFT_MINUTES);
    expect(shiftMinutes('09:00', '21:00')).toBeLessThanOrEqual(MAX_SHIFT_MINUTES);
  });
});
