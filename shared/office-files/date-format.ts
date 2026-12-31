/** A day and a time as a cell shows them. Excel keeps both as days since its first one. */
import type { FormatPiece } from './number-format';

const DAY_MS = 86_400_000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** The last day Excel knows, in the year 9999. */
const LAST_DAY = 2_958_466;

const two = (value: number): string => String(value).padStart(2, '0');

/** Day 60 of the first calendar is 29 February 1900, which never was: the days before it count one less. */
const firstDay = (days: number, from1904: boolean): number => (from1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, days < 60 ? 31 : 30));

/** The number Excel keeps for a moment, given as if in UTC. */
export const serialOf = (moment: number): number => (moment - Date.UTC(1899, 11, 30)) / DAY_MS;

/** Signs that belong together (`yyyy`) as one, words as they are. */
function gathered(pieces: readonly FormatPiece[]): FormatPiece[] {
  const out: FormatPiece[] = [];
  for (const { text, words } of pieces) {
    const last = out.at(-1);
    const sign = words ? text : /^[ymdhs]$/i.test(text) ? text.toLowerCase() : text;
    if (!words && last !== undefined && !last.words && /^[ymdhs0]$/.test(sign) && last.text[0] === sign) {
      out[out.length - 1] = { text: last.text + sign, words };
    } else {
      out.push({ text: sign, words });
    }
  }
  return out;
}

const isClock = (piece: FormatPiece | undefined, sign: string): boolean => piece !== undefined && !piece.words && piece.text.replace('[', '').startsWith(sign);
const isSign = ({ text, words }: FormatPiece): boolean => !words && /^\[?[ymdhs]/.test(text);

/** Whether the `m` at `at` are minutes: they stand behind hours or before seconds. */
function isMinutes(signs: readonly FormatPiece[], piece: FormatPiece): boolean {
  const at = signs.indexOf(piece);
  return isClock(signs[at - 1], 'h') || isClock(signs[at + 1], 's');
}

interface Moment {
  readonly date: Date;
  readonly days: number;
  readonly half: boolean;
}

function dayPart(text: string, { date }: Moment): string {
  const [year, month, day] = [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()];
  switch (text) {
    case 'd':
      return String(day);
    case 'dd':
      return two(day);
    case 'ddd':
      return DAYS[date.getUTCDay()]!.slice(0, 3);
    case 'm':
      return String(month + 1);
    case 'mm':
      return two(month + 1);
    case 'mmm':
      return MONTHS[month]!.slice(0, 3);
    case 'mmmmm':
      return MONTHS[month]![0]!;
    default:
      return text[0] === 'y' ? (text.length < 3 ? two(year % 100) : String(year)) : text[0] === 'm' ? MONTHS[month]! : DAYS[date.getUTCDay()]!;
  }
}

function clockPart(text: string, { date, days, half }: Moment): string {
  const bare = text.replace(/[[\]]/g, '');
  const wide = (value: number): string => (bare.length > 1 ? two(value) : String(value));
  if (text[0] === '[') {
    return wide(Math.floor(days * (bare[0] === 'h' ? 24 : bare[0] === 'm' ? 1440 : 86_400) + 1e-6));
  }
  const hour = date.getUTCHours();
  return wide(bare[0] === 'h' ? (half ? hour % 12 || 12 : hour) : bare[0] === 'm' ? date.getUTCMinutes() : date.getUTCSeconds());
}

/** Null: the number is no day Excel knows. */
export function shownDate(value: number, pieces: readonly FormatPiece[], from1904: boolean): string | null {
  if (value < 0 || value >= LAST_DAY) {
    return null;
  }
  const all = gathered(pieces);
  const signs = all.filter(isSign);
  const parts = all.some(({ text, words }) => !words && /^0+$/.test(text));
  // Without parts of a second the clock shows whole ones, rounded.
  const ms = parts ? Math.round(value * DAY_MS) : Math.round(value * 86_400) * 1000;
  const moment: Moment = { date: new Date(firstDay(value, from1904) + ms), days: value, half: all.some(({ text, words }) => !words && /^a/i.test(text)) };
  return all.map((piece) => {
    const { text, words } = piece;
    if (words) {
      return text;
    }
    if (/^a/i.test(text)) {
      return moment.date.getUTCHours() < 12 ? 'AM' : 'PM';
    }
    if (/^0+$/.test(text)) {
      return String(moment.date.getUTCMilliseconds()).padStart(3, '0').slice(0, text.length);
    }
    if (!isSign(piece)) {
      return text === '@' ? '' : text;
    }
    return /^\[|^[hs]/.test(text) || (text[0] === 'm' && text.length < 3 && isMinutes(signs, piece)) ? clockPart(text, moment) : dayPart(text, moment);
  }).join('').trim();
}
