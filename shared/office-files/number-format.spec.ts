import { describe, expect, it } from 'vitest';
import { shownNumber } from './number-format';

describe('a number as a cell shows it', () => {
  it.each([
    [1234.5, 'General', '1234.5'],
    [0.1 + 0.2, 'General', '0.3'],
    [1.005, '0.00', '1.01'],
    [-1234.567, '#,##0.00', '-1234.57'],
    [-5, '0.00;[Red](0.00)', '(5.00)'],
    [0, '0;-0;"none"', 'none'],
    [0.5, '#.##', '.5'],
    [5, '0.0#', '5.0'],
    [0.256, '0.0%', '25.6%'],
    [1234567, '0.0,,"M"', '1.2M'],
    [12345, '0.00E+00', '1.23E+04'],
    [42, '"No. "000', 'No. 042'],
    [1234, '00-00', '12-34'],
    [3, '[<5]"few";"many"', 'few'],
    [7.5, '# ?/?', '7.5'],
    [1200, '_-* #,##0.00\\ "€"_-;\\-* #,##0.00\\ "€"_-', '1200.00 €'],
    [46387, 'dd.mm.yyyy', '31.12.2026'],
    [46387, 'm/d/yyyy', '2026-12-31'],
    [46387.75, 'dddd, d mmmm yy h:mm AM/PM', 'Thursday, 31 December 26 6:00 PM'],
    [46387.5210648, 'hh:mm:ss', '12:30:20'],
    [1.5, '[h]:mm', '36:00'],
    [0.0423611111, 'mm:ss.0', '01:00.0'],
    [1, 'yyyy-mm-dd', '1900-01-01'],
    [61, 'yyyy-mm-dd', '1900-03-01'],
    [-1, 'yyyy-mm-dd', '-1'],
  ])('%s as %s is %s', (value, format, shown) => {
    expect(shownNumber(value, format)).toBe(shown);
  });

  it('counts from 1904 where the workbook does', () => {
    expect(shownNumber(0, 'yyyy-mm-dd', true)).toBe('1904-01-01');
  });
});
