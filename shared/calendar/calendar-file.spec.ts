import { describe, expect, it } from 'vitest';
import { calendarOverview, calendarText, type CalendarEntry } from './index';

const NOW = new Date('2027-01-05T10:00:00Z');
const LATER = new Date('2027-02-01T08:00:00Z');
const wall = (text: string): number => Date.parse(`${text}Z`);
const timed = (title: string, start: string, over: Partial<CalendarEntry> = {}): CalendarEntry => ({ title, when: { start: { wall: wall(start), zone: 'Europe/Athens' } }, ...over });
const write = (entries: readonly CalendarEntry[], before: string | null = null, now = NOW): string => calendarText('Crete', entries, before, now).text;
const values = (text: string, name: string): string[] => text.split('\n').filter((line) => line.startsWith(`${name}:`)).map((line) => line.slice(name.length + 1));

/** The offset the file gives a clock time of a zone: that of the last change of its clock before it, as a calendar program reads it. */
function offsetIn(text: string, zone: string, time: string): string {
  const block = text.split('BEGIN:VTIMEZONE\n').find((one) => one.startsWith(`TZID:${zone}\n`))!;
  const changes = [...block.matchAll(/DTSTART:(\S+)\nTZOFFSETFROM:\S+\nTZOFFSETTO:(\S+)/g)].filter(([, at]) => at! <= time);
  return changes.at(-1)![2]!;
}

describe('a calendar file', () => {
  it('names the clock of each end of a flight, and explains both zones', () => {
    const text = write([{ title: 'Flight', when: { start: { wall: wall('2027-06-03T09:30'), zone: 'Europe/Berlin' }, end: { wall: wall('2027-06-03T18:05'), zone: 'America/New_York' } } }]);
    expect(text).toContain('DTSTART;TZID=Europe/Berlin:20270603T093000\nDTEND;TZID=America/New_York:20270603T180500\n');
    expect(offsetIn(text, 'Europe/Berlin', '20270603T093000')).toBe('+0200');
    expect(offsetIn(text, 'America/New_York', '20270603T180500')).toBe('-0400');
  });

  it.each([
    ['Europe/Berlin', '20270328T015900', '+0100'],
    ['Europe/Berlin', '20270328T030000', '+0200'],
    ['Europe/Berlin', '20271031T030000', '+0100'],
    ['Australia/Sydney', '20270115T120000', '+1100'],
    ['Australia/Sydney', '20270701T120000', '+1000'],
    ['Asia/Kolkata', '20270701T120000', '+0530'],
    ['America/St_Johns', '20270115T120000', '-0330'],
  ])('knows the clock of %s at %s', (zone, time, offset) => {
    expect(offsetIn(write([{ title: 'a', when: { start: { wall: wall('2027-07-01T12:00'), zone } } }]), zone, time)).toBe(offset);
  });

  it('writes a time in UTC without a zone', () => {
    const text = write([{ title: 'a', when: { start: { wall: wall('2027-06-03T09:30'), zone: 'UTC' } } }]);
    expect(text).toContain('DTSTART:20270603T093000Z\n');
    expect(text).not.toContain('VTIMEZONE');
  });

  it('ends whole days on the day after the last, over the end of a month', () => {
    const text = write([{ title: 'Hotel', when: { firstDay: wall('2027-02-26T00:00'), lastDay: wall('2027-02-28T00:00') } }]);
    expect(text).toContain('DTSTART;VALUE=DATE:20270226\nDTEND;VALUE=DATE:20270301\n');
    expect(calendarOverview(text)).toContain('2027-02-26 \u2013 2027-02-28');
  });

  it('escapes what separates values, and reads it back', () => {
    const note = 'Room 4; bring a towel, C:\\new\nBooking: 77\u0007';
    const text = write([timed('Caf\u00e9; M\u00fcller, "Zum \u00d6lbaum"', '2027-06-03T14:00', { note, place: 'Gate 3, Heraklion' })]);
    expect(text).toContain('SUMMARY:Caf\u00e9\\; M\u00fcller\\, "Zum \u00d6lbaum"\n');
    expect(text).toContain('DESCRIPTION:Room 4\\; bring a towel\\, C:\\\\new\\nBooking: 77\n');
    expect(calendarOverview(text)).toContain('  Room 4; bring a towel, C:\\new\n  Booking: 77\n');
  });

  it('folds a long line at 75 octets and never within a letter', () => {
    const note = '\u00dcber die Br\u00fccke \ud83c\udf0a zur F\u00e4hre '.repeat(12).trim();
    const text = write([timed('Ferry', '2027-06-03T14:00', { note })]);
    expect(Math.max(...text.split('\n').map((line) => Buffer.byteLength(line)))).toBeLessThanOrEqual(75);
    expect(text).not.toContain('\ufffd');
    expect(calendarOverview(text)).toContain(note);
  });

  it('sets an alarm that is not taken for the note', () => {
    const text = write([timed('Ferry', '2027-06-03T14:00', { alarm: 45 })]);
    expect(text).toContain('BEGIN:VALARM\nACTION:DISPLAY\nDESCRIPTION:Ferry\nTRIGGER:-PT45M\nEND:VALARM\nEND:VEVENT\n');
    expect(calendarOverview(text)).toBe('Ferry\n  2027-06-03 14:00 (Europe/Athens)\n  Alarm 45 min before\n');
  });
});

describe('a calendar file written again', () => {
  const FIRST = [timed('Ferry', '2027-06-03T21:00'), timed('Breakfast', '2027-06-04T08:00'), timed('Breakfast', '2027-06-05T08:00')];
  const before = write(FIRST);
  const uids = values(before, 'UID');

  it('stays to the letter when nothing changed', () => {
    expect(new Set(uids).size).toBe(3);
    expect(write(FIRST, before, LATER)).toBe(before);
  });

  it('keeps the UID of an entry that was moved, renamed or got a new place in the list, and counts its version up', () => {
    const after = write([timed('Breakfast', '2027-06-05T08:00'), timed('Night ferry', '2027-06-03T21:00'), timed('Breakfast', '2027-06-04T09:30')], before, LATER);
    expect(values(after, 'UID')).toEqual([uids[2], uids[0], uids[1]]);
    expect(values(after, 'SEQUENCE')).toEqual(['0', '1', '1']);
    expect(values(after, 'DTSTAMP')).toEqual(['20270105T100000Z', '20270201T080000Z', '20270201T080000Z']);
  });

  it('gives a new entry a UID of its own, and says how many are gone', () => {
    const { text, dropped } = calendarText('Crete', [FIRST[0]!, timed('Knossos', '2027-06-06T10:00')], before, LATER);
    expect(values(text, 'UID')[0]).toBe(uids[0]);
    expect(uids).not.toContain(values(text, 'UID')[1]);
    expect(dropped).toBe(2);
  });
});
