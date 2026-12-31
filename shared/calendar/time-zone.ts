/**
 * Time zones for a calendar file: their offsets come from the runtime's own table. A file explains each zone it names
 * with the changes of its clock around its entries, so a program that does not know the name is right as well.
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const formats = new Map<string, Intl.DateTimeFormat>();

/** The zone's own name (`europe/athens` becomes `Europe/Athens`), or null where there is none; a bare offset is no zone. */
export function zoneNamed(name: string): string | null {
  if (!/^[a-z]/i.test(name)) {
    return null;
  }
  try {
    return new Intl.DateTimeFormat('en', { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/** The zone of this computer. */
export const ownZone = (): string => new Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Minutes a zone is ahead of UTC at a moment. */
export function offsetAt(zone: string, at: number): number {
  let format = formats.get(zone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
    formats.set(zone, format);
  }
  const part = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
  const wall = Date.UTC(part['year']!, part['month']! - 1, part['day'], part['hour'], part['minute']);
  return Math.round((wall - at) / MINUTE);
}

/** The moment a clock in the zone shows `wall`, given as if it were UTC. */
export function momentOf(wall: number, zone: string): number {
  const guess = wall - offsetAt(zone, wall) * MINUTE;
  return wall - offsetAt(zone, guess) * MINUTE;
}

interface ClockChange {
  readonly at: number;
  readonly from: number;
  readonly to: number;
}

/** The changes of the zone's clock between two moments, to the minute. */
function clockChanges(zone: string, start: number, end: number): ClockChange[] {
  const found: ClockChange[] = [];
  for (let day = start; day < end; day += DAY) {
    const [from, to] = [offsetAt(zone, day), offsetAt(zone, day + DAY)];
    if (from !== to) {
      let [before, after] = [day, day + DAY];
      while (after - before > MINUTE) {
        const middle = before + Math.floor((after - before) / 2 / MINUTE) * MINUTE;
        [before, after] = offsetAt(zone, middle) === from ? [middle, after] : [before, middle];
      }
      found.push({ at: after, from, to });
    }
  }
  return found;
}

const two = (value: number): string => String(value).padStart(2, '0');
const offsetText = (minutes: number): string => `${minutes < 0 ? '-' : '+'}${two(Math.floor(Math.abs(minutes) / 60))}${two(Math.abs(minutes) % 60)}`;

/** `20270603T140000` of a clock time given as if it were UTC. */
export const wallText = (wall: number): string => new Date(wall).toISOString().slice(0, 19).replace(/[-:]/g, '');

const observance = (kind: 'STANDARD' | 'DAYLIGHT', { at, from, to }: ClockChange): string[] => [
  `BEGIN:${kind}`,
  `DTSTART:${wallText(at + from * MINUTE)}`,
  `TZOFFSETFROM:${offsetText(from)}`,
  `TZOFFSETTO:${offsetText(to)}`,
  `END:${kind}`,
];

/** The `VTIMEZONE` of a zone for entries between the years `first` and `last`; the year before is in it, for the clock in force at the start. */
export function zoneLines(zone: string, first: number, last: number): string[] {
  const start = Date.UTC(first - 1, 0, 1);
  const changes = clockChanges(zone, start, Date.UTC(last + 1, 0, 1));
  const now = offsetAt(zone, start);
  return [
    'BEGIN:VTIMEZONE',
    `TZID:${zone}`,
    ...observance(changes[0] !== undefined && changes[0].to < now ? 'DAYLIGHT' : 'STANDARD', { at: start, from: now, to: now }),
    ...changes.flatMap((change) => observance(change.to > change.from ? 'DAYLIGHT' : 'STANDARD', change)),
    'END:VTIMEZONE',
  ];
}
