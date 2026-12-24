/**
 * The month grid every calendar in the app draws (req-471): the Calendar
 * panel's mini-calendar and the drawn date picker. Pure date arithmetic on
 * local `YYYY-MM-DD` strings, Monday first, always six rows so a grid keeps
 * one height in every month.
 */
import { formatDate } from './timestamp';

/** One cell of a month grid. */
export interface MonthGridDay {
  /** `YYYY-MM-DD`, local time. */
  readonly iso: string;
  readonly dayOfMonth: number;
  /** False for the leading/trailing days that belong to the adjacent month. */
  readonly inMonth: boolean;
}

/** A year and a 0-based month. */
export interface YearMonth {
  readonly year: number;
  readonly month: number;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Six Monday-first weeks covering `month` (0-11) of `year`. */
export function monthGrid(year: number, month: number): readonly (readonly MonthGridDay[])[] {
  const firstOfMonth = new Date(year, month, 1);
  // Monday = 0 … Sunday = 6.
  const lead = (firstOfMonth.getDay() + 6) % 7;
  const cursor = new Date(year, month, 1 - lead);
  const weeks: MonthGridDay[][] = [];
  for (let week = 0; week < 6; week++) {
    const row: MonthGridDay[] = [];
    for (let day = 0; day < 7; day++) {
      row.push({ iso: formatDate(cursor), dayOfMonth: cursor.getDate(), inMonth: cursor.getMonth() === month });
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(row);
  }
  return weeks;
}

/** A local `YYYY-MM-DD` as a Date at local midnight, or null when malformed. */
export function parseIsoDate(iso: string): Date | null {
  const match = ISO_DATE.exec(iso);
  if (match === null) {
    return null;
  }
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return formatDate(date) === iso ? date : null;
}

/** `iso` moved by `days` (negative goes back). */
export function addDays(iso: string, days: number): string {
  const date = parseIsoDate(iso) ?? new Date();
  date.setDate(date.getDate() + days);
  return formatDate(date);
}

/**
 * `iso` moved by `months`, the day clamped to the target month's length
 * (Jan 31 + 1 month = Feb 28/29).
 */
export function addMonths(iso: string, months: number): string {
  const date = parseIsoDate(iso) ?? new Date();
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(date.getDate(), lastDay));
  return formatDate(target);
}

/** The year and month `iso` falls in. */
export function yearMonthOf(iso: string): YearMonth {
  const date = parseIsoDate(iso) ?? new Date();
  return { year: date.getFullYear(), month: date.getMonth() };
}

/** `ym` moved by `months`. */
export function shiftMonth(ym: YearMonth, months: number): YearMonth {
  const index = ym.year * 12 + ym.month + months;
  return { year: Math.floor(index / 12), month: ((index % 12) + 12) % 12 };
}
