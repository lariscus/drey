import { formatDate } from '../../../shared/timestamp';

const DAYS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
const MONTHS: Readonly<Record<string, number>> = { PageUp: -1, PageDown: 1 };

/** The day (`YYYY-MM-DD`) `key` leads to from `iso`; null for a key that does not move. A shorter month ends the jump on its last day. */
export function dayForKey(iso: string, key: string): string | null {
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
  const days = DAYS[key];
  if (days !== undefined) {
    return formatDate(new Date(year, month - 1, day + days));
  }
  const months = MONTHS[key];
  if (months === undefined) {
    return null;
  }
  const last = new Date(year, month + months, 0).getDate();
  return formatDate(new Date(year, month - 1 + months, Math.min(day, last)));
}
