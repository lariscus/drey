/**
 * `vault_calendar_file`: a model names the entries, Drey writes the calendar file (`.ics`) beside a note. Every rule of
 * the changing tools holds. It is a file of the vault and goes to no calendar service: the owner opens it himself.
 */
import { calendarOverview, calendarText, isOwnCalendar, momentOf, ownZone, zoneNamed, type CalendarEntry, type ZonedTime } from '../calendar';
import { currentText } from './current-text';
import { VAULT_ONE } from './defs';
import { fail, ok, plural, type McpToolDef, type McpToolResult } from './types';
import { commit } from './write-commit';
import { refuseWrite, type WriteContext } from './write-context';

export const VAULT_CALENDAR_FILE: McpToolDef = {
  name: 'vault_calendar_file',
  description:
    'Make a calendar file (.ics) when the user wants dates in his calendar: a trip, appointments. You name the entries and Drey writes the file; ' +
    'he opens it himself, in Outlook or on his phone. Put it beside the note it belongs to. To change it, call this again with the ' +
    'same `path` and all entries: those that stay keep their identity, so importing it again changes them.',
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Vault-relative path of the file, e.g. "Travel/Crete.ics" beside "Travel/Crete.md".' },
      entries: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            start: { type: 'string', description: 'YYYY-MM-DDTHH:MM as the clock at the place shows it, or YYYY-MM-DD for whole days.' },
            end: { type: 'string', description: 'In the same form. For whole days the last day; leave it out for one day, or when no end is known.' },
            zone: { type: 'string', description: 'Time zone of the start, e.g. "Europe/Athens". Name it whenever the place is in another zone than the user\'s own, which is the default.' },
            end_zone: { type: 'string', description: 'Time zone of the end where it is another one, as for a flight.' },
            place: { type: 'string', description: 'Address or name of the place.' },
            note: { type: 'string', description: 'What he needs there: booking number, what to bring. Plain text.' },
            alarm: { type: 'integer', description: 'Minutes before the start his calendar reminds him. Only when he wants one.' },
          },
          required: ['title', 'start'],
        },
      },
      vault: VAULT_ONE,
    },
    required: ['path', 'entries'],
  },
};

const TIME = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::\d\d)?)?$/;

/** What is wrong with an entry, in words for the model. */
class Mistake extends Error {}

const textOf = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined);

/** A day or a time as if it were UTC. */
function clockOf(name: string, value: unknown): { readonly wall: number; readonly isDay: boolean } {
  const text = textOf(value) ?? '';
  const found = TIME.exec(text);
  const [year, month, day, hour, minute] = (found ?? []).slice(1).map((part) => (part === undefined ? undefined : Number(part)));
  const wall = Date.UTC(year ?? NaN, (month ?? NaN) - 1, day, hour ?? 0, minute ?? 0);
  // A 30th of February or an hour 25 would roll over to another time.
  const said = Number.isNaN(wall) ? '' : new Date(wall).toISOString().slice(0, 16);
  if (found === null || said !== `${text.slice(0, 10)}T${hour === undefined ? '00:00' : text.slice(11, 16)}`) {
    throw new Mistake(`\`${name}\` is ${JSON.stringify(value ?? null)}, and has to be a time like 2027-06-03T14:00 or a day like 2027-06-03`);
  }
  return { wall, isDay: hour === undefined };
}

function zoneOf(name: string, value: unknown, otherwise: string): string {
  const asked = textOf(value);
  const zone = asked === undefined ? otherwise : zoneNamed(asked);
  if (zone === null) {
    throw new Mistake(`\`${name}\` is ${JSON.stringify(value)}, and has to be the name of a time zone like Europe/Athens`);
  }
  return zone;
}

function whenOf(raw: Record<string, unknown>): CalendarEntry['when'] {
  const start = clockOf('start', raw['start']);
  const end = textOf(raw['end']) === undefined ? null : clockOf('end', raw['end']);
  if (end !== null && end.isDay !== start.isDay) {
    throw new Mistake('`start` and `end` have to be both days or both times');
  }
  const [zone, late] = [zoneOf('zone', raw['zone'], ownZone()), 'the end lies before the start'];
  if (start.isDay) {
    if (end !== null && end.wall < start.wall) {
      throw new Mistake(late);
    }
    return { firstDay: start.wall, lastDay: (end ?? start).wall };
  }
  const from: ZonedTime = { wall: start.wall, zone };
  if (end === null) {
    return { start: from };
  }
  const to: ZonedTime = { wall: end.wall, zone: zoneOf('end_zone', raw['end_zone'], zone) };
  if (momentOf(to.wall, to.zone) < momentOf(from.wall, from.zone)) {
    throw new Mistake(`${late}, by the clocks of ${from.zone} and ${to.zone}`);
  }
  return { start: from, end: to };
}

function entryOf(raw: Record<string, unknown>): CalendarEntry {
  const [title, place, note, alarm] = [textOf(raw['title']), textOf(raw['place']), textOf(raw['note']), raw['alarm']];
  if (title === undefined) {
    throw new Mistake('it has no `title`');
  }
  if (alarm !== undefined && alarm !== null && !(Number.isInteger(alarm) && (alarm as number) >= 0)) {
    throw new Mistake('`alarm` has to be a whole number of minutes before the start');
  }
  return { title, when: whenOf(raw), ...(place === undefined ? {} : { place }), ...(note === undefined ? {} : { note }), ...(typeof alarm === 'number' ? { alarm } : {}) };
}

/** The entries of a call, or the text that says which one cannot be written. */
function entriesOf(raw: unknown): CalendarEntry[] | string {
  if (!Array.isArray(raw) || raw.length === 0) {
    return 'Error: vault_calendar_file needs `entries`, a list of at least one {"title": "\u2026", "start": "2027-06-03T14:00"}.';
  }
  const entries: CalendarEntry[] = [];
  for (const [at, one] of raw.entries()) {
    try {
      entries.push(entryOf((one ?? {}) as Record<string, unknown>));
    } catch (error) {
      if (error instanceof Mistake) {
        return `Error: entry ${at + 1} cannot be written: ${error.message}. Nothing was written.`;
      }
      throw error;
    }
  }
  return entries;
}

export async function vaultCalendarFile(ctx: WriteContext, args: Record<string, unknown>): Promise<McpToolResult> {
  const located = ctx.scope.locate(args['path'], args['vault']);
  if ('error' in located) {
    return fail(located.error);
  }
  const { vault } = located;
  const path = `${located.path.replace(/\.(?:ics|md)$/i, '')}.ics`;
  const refused = await refuseWrite(ctx, vault, path);
  if (refused !== null) {
    return refused;
  }
  const entries = entriesOf(args['entries']);
  if (typeof entries === 'string') {
    return fail(entries);
  }
  const file = await currentText(ctx.deps, vault.id, path);
  if (file !== null && !isOwnCalendar(file.text)) {
    return fail(`Error: ${path} was made by another program, and what it holds could be lost, so nothing was written. Choose another name.`);
  }
  const name = path.slice(path.lastIndexOf('/') + 1, -'.ics'.length);
  const { text, dropped } = calendarText(name, entries, file?.text ?? null);
  if (text === file?.text) {
    return ok(`No change: ${path} already holds these entries.`);
  }
  const shown = { before: file === null ? '' : calendarOverview(file.text), after: calendarOverview(text) };
  // A new file is written as it is given here, and the format asks for these line ends; a file that is there keeps its own.
  const done = await commit({ ...ctx, shown }, vault, path, file, file === null ? text.replace(/\n/g, '\r\n') : text, 'overwrite');
  if (typeof done !== 'string') {
    return done;
  }
  const gone = dropped === 0 ? '' : ` ${plural(dropped, 'entry', 'entries')} of before ${dropped === 1 ? 'is' : 'are'} not in it any more: tell the user to delete ${dropped === 1 ? 'it' : 'them'} in his calendar if he imported the file already.`;
  return ok(`${file === null ? 'Created' : 'Changed'} ${path} with ${plural(entries.length, 'entry', 'entries')}. A click on it in Drey opens it in the user's calendar program.${gone}${done}`);
}
