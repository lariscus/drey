import { describe, expect, it } from 'vitest';
import { addDays, addMonths, monthGrid, parseIsoDate, shiftMonth, yearMonthOf } from './month-grid';

describe('monthGrid', () => {
  it('draws six Monday-first weeks', () => {
    const weeks = monthGrid(2026, 10); // November 2026 starts on a Sunday
    expect(weeks).toHaveLength(6);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(weeks[0]![0]).toEqual({ iso: '2026-10-26', dayOfMonth: 26, inMonth: false });
    expect(weeks[0]![6]).toEqual({ iso: '2026-11-01', dayOfMonth: 1, inMonth: true });
  });

  it("marks only the month's own days in-month", () => {
    const days = monthGrid(2026, 1).flat(); // February 2026
    expect(days.filter((day) => day.inMonth)).toHaveLength(28);
  });
});

describe('date steps', () => {
  it('parses only real dates', () => {
    expect(parseIsoDate('2026-02-29')).toBeNull();
    expect(parseIsoDate('2026-1-01')).toBeNull();
    expect(parseIsoDate('2028-02-29')?.getDate()).toBe(29);
  });

  it('moves by days across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('moves by months and clamps the day', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-03-15', -3)).toBe('2025-12-15');
  });

  it('shifts a year-month', () => {
    expect(shiftMonth({ year: 2026, month: 0 }, -1)).toEqual({ year: 2025, month: 11 });
    expect(shiftMonth({ year: 2026, month: 11 }, 1)).toEqual({ year: 2027, month: 0 });
    expect(yearMonthOf('2026-11-23')).toEqual({ year: 2026, month: 10 });
  });
});
