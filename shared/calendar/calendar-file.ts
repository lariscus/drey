/**
 * A calendar file (`.ics`, RFC 5545) from a list of entries. An entry that is written again keeps its UID, so a calendar
 * that has it already changes it instead of adding a second one.
 */
import { escapeText, foldLine, unescapeText, unfoldedLines } from './ical-text';
import { wallText, zoneLines } from './time-zone';

const DAY = 24 * 60 * 60_000;
const PRODUCT = 'PRODID:-//Drey//Calendar file//EN';

/** A time as a clock at the place shows it (`wall`, as if it were UTC), and the zone of that clock. */
export interface ZonedTime {
  readonly wall: number;
  readonly zone: string;
}

export interface CalendarEntry {
  readonly title: string;
  /** Whole days, the last one included, or a time with its end where it has one. */
  readonly when: { readonly firstDay: number; readonly lastDay: number } | { readonly start: ZonedTime; readonly end?: ZonedTime };
  readonly place?: string;
  readonly note?: string;
  /** Minutes before the start. */
  readonly alarm?: number;
}

/** An entry as it stands in a file: what tells it from others and counts its versions, and the lines that say what it is. */
interface Written {
  readonly uid: string;
  readonly stamp: string;
  readonly sequence: number;
  readonly body: readonly string[];
}

const dayText = (day: number): string => wallText(day).slice(0, 8);
const timeLine = (name: string, { wall, zone }: ZonedTime): string => (zone === 'UTC' ? `${name}:${wallText(wall)}Z` : `${name};TZID=${zone}:${wallText(wall)}`);

function bodyOf({ title, when, place, note, alarm }: CalendarEntry): string[] {
  const times =
    'start' in when
      ? [timeLine('DTSTART', when.start), ...(when.end === undefined ? [] : [timeLine('DTEND', when.end)])]
      : // The end of whole days is the day after the last, and they do not count as busy.
        [`DTSTART;VALUE=DATE:${dayText(when.firstDay)}`, `DTEND;VALUE=DATE:${dayText(when.lastDay + DAY)}`, 'TRANSP:TRANSPARENT'];
  const summary = escapeText(title);
  return [
    ...times,
    `SUMMARY:${summary}`,
    ...(place === undefined ? [] : [`LOCATION:${escapeText(place)}`]),
    ...(note === undefined ? [] : [`DESCRIPTION:${escapeText(note)}`]),
    ...(alarm === undefined ? [] : ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${summary}`, `TRIGGER:-PT${alarm}M`, 'END:VALARM']),
  ];
}

const HEAD = /^(?:UID|DTSTAMP|SEQUENCE):/;

function entriesIn(text: string): Written[] {
  const lines = unfoldedLines(text);
  return lines.flatMap((line, at) => {
    if (line !== 'BEGIN:VEVENT') {
      return [];
    }
    const inside = lines.slice(at + 1, lines.indexOf('END:VEVENT', at));
    const value = (name: string): string => inside.find((one) => one.startsWith(`${name}:`))?.slice(name.length + 1) ?? '';
    return [{ uid: value('UID'), stamp: value('DTSTAMP'), sequence: Number(value('SEQUENCE')) || 0, body: inside.filter((one) => !HEAD.test(one)) }];
  });
}

const lineOf = (body: readonly string[], name: string): string | undefined => body.find((line) => line.startsWith(name));

/** What makes two entries the same one, the surest first: its name and its start, its name, its start. */
const SAME: readonly ((body: readonly string[]) => string)[] = [
  (body) => `${lineOf(body, 'SUMMARY:')}\n${lineOf(body, 'DTSTART')}`,
  (body) => `${lineOf(body, 'SUMMARY:')}`,
  (body) => `${lineOf(body, 'DTSTART')}`,
];

/** For each entry the one it was in the file before. */
function earlierOf(bodies: readonly (readonly string[])[], before: readonly Written[]): Map<number, Written> {
  const left = new Set(before);
  const found = new Map<number, Written>();
  for (const same of SAME) {
    bodies.forEach((body, at) => {
      const match = found.has(at) ? undefined : [...left].find((one) => same(one.body) === same(body));
      if (match !== undefined) {
        found.set(at, match);
        left.delete(match);
      }
    });
  }
  return found;
}

/** Whether Drey wrote this file: another program's may hold what an entry here cannot. */
export const isOwnCalendar = (text: string): boolean => unfoldedLines(text).includes(PRODUCT);

export interface CalendarText {
  /** With `\n` line ends. */
  readonly text: string;
  /** How many entries of the file before are not in it any more. */
  readonly dropped: number;
}

/** The file with these entries, in place of `before`. An entry that says the same as before stays to the letter. */
export function calendarText(name: string, entries: readonly CalendarEntry[], before: string | null, now = new Date()): CalendarText {
  const stamp = `${wallText(now.getTime())}Z`;
  const bodies = entries.map(bodyOf);
  const old = before === null ? [] : entriesIn(before);
  const earlier = earlierOf(bodies, old);
  const events = bodies.flatMap((body, at) => {
    const was = earlier.get(at);
    const same = was !== undefined && was.body.join('\n') === body.join('\n');
    return [
      'BEGIN:VEVENT',
      `UID:${was?.uid ?? `${globalThis.crypto.randomUUID()}@drey`}`,
      `DTSTAMP:${same ? was.stamp : stamp}`,
      `SEQUENCE:${was === undefined ? 0 : same ? was.sequence : was.sequence + 1}`,
      ...body,
      'END:VEVENT',
    ];
  });
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', PRODUCT, 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${escapeText(name)}`, ...zonesOf(entries), ...events, 'END:VCALENDAR'];
  return { text: `${lines.map(foldLine).join('\n')}\n`, dropped: old.length - earlier.size };
}

function zonesOf(entries: readonly CalendarEntry[]): string[] {
  const times = entries.flatMap(({ when }) => ('start' in when ? [when.start, ...(when.end === undefined ? [] : [when.end])] : [])).filter(({ zone }) => zone !== 'UTC');
  return [...new Set(times.map(({ zone }) => zone))].flatMap((zone) => {
    const years = times.filter((time) => time.zone === zone).map(({ wall }) => new Date(wall).getUTCFullYear());
    return zoneLines(zone, Math.min(...years), Math.max(...years));
  });
}

/** The entries of a file as somebody reads them, for the question whether it may be written. */
export function calendarOverview(text: string): string {
  return entriesIn(text)
    .map(({ body }) => {
      const alarmAt = body.indexOf('BEGIN:VALARM');
      const own = alarmAt === -1 ? body : body.slice(0, alarmAt);
      const value = (name: string): string[] => {
        const line = lineOf(own, name);
        return line === undefined ? [] : [unescapeText(line.slice(line.indexOf(':') + 1))];
      };
      const alarm = /^TRIGGER:-PT(\d+)M$/m.exec(body.join('\n'))?.[1];
      const [start, end] = [timeIn(lineOf(body, 'DTSTART')), timeIn(lineOf(body, 'DTEND'), true)];
      const zone = / \(.*\)$/.exec(end)?.[0] ?? '';
      // A zone both ends share is named once.
      const from = zone !== '' && start.endsWith(zone) ? start.slice(0, -zone.length) : start;
      const lines = [[from, end].filter((part) => part !== '').join(' \u2013 '), ...value('LOCATION'), ...value('DESCRIPTION'), ...(alarm === undefined ? [] : [`Alarm ${alarm} min before`])];
      return [...value('SUMMARY'), ...lines.map((line) => `  ${line.replace(/\n/g, '\n  ')}`), ''].join('\n');
    })
    .join('\n');
}

/** `2027-06-03 14:00 (Europe/Athens)`; the end of whole days as their last day. */
function timeIn(line: string | undefined, isEnd = false): string {
  const [, zone, year, month, day, hour, minute] = /^[A-Z]+(?:;TZID=([^:]+)|;VALUE=DATE)?:(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d))?/.exec(line ?? '') ?? [];
  if (year === undefined) {
    return '';
  }
  if (hour === undefined) {
    return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)) - (isEnd ? DAY : 0)).toISOString().slice(0, 10);
  }
  return `${year}-${month}-${day} ${hour}:${minute} (${zone ?? 'UTC'})`;
}
