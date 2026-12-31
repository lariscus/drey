import { describe, expect, it, vi } from 'vitest';
import { ASSISTANT, harness, textOf } from './comments.fixture';
import { stepSession } from './steps';
import type { VaultCallOptions } from './types';

const PATH = 'Travel/Crete.ics';
const FERRY = { title: 'Ferry', start: '2027-06-03T21:00', end: '2027-06-04T06:00', zone: 'europe/athens', place: 'Piraeus' };
const asked = (over: Partial<VaultCallOptions> = {}): VaultCallOptions => ({ origin: 'assistant', write: 'auto', steps: stepSession(), ...over });
const make = (h: ReturnType<typeof harness>, entries: unknown, path = PATH, options = asked()) => h.tools.call('vault_calendar_file', { path, entries }, options);

describe('vault_calendar_file', () => {
  it('writes the file with the line ends of the format and tells the chat of it', async () => {
    const h = harness();
    const onChange = vi.fn();
    const result = await make(h, [FERRY], 'Travel/Crete.md', asked({ onChange }));
    expect(textOf(result)).toContain('Created Travel/Crete.ics with 1 entry.');
    expect(h.files[PATH]).toContain('DTSTART;TZID=Europe/Athens:20270603T210000\r\n');
    expect(h.files[PATH]!.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ path: PATH }));
  });

  it('changes its own file in place, with one line end each, and names what is gone', async () => {
    const h = harness();
    await make(h, [FERRY, { title: 'Hotel', start: '2027-06-04', end: '2027-06-10' }]);
    const uid = /UID:(\S+)/.exec(h.files[PATH]!)![1];
    const result = await make(h, [{ ...FERRY, start: '2027-06-03T22:00' }]);
    expect(textOf(result)).toMatch(/^Changed Travel\/Crete\.ics with 1 entry\..* 1 entry of before is not in it any more/);
    expect(h.files[PATH]).toContain(`UID:${uid}\r\n`);
    expect(h.files[PATH]).not.toContain('\r\r');
    expect(textOf(await make(h, [{ ...FERRY, start: '2027-06-03T22:00' }]))).toMatch(/^No change/);
  });

  it('asks where a new file is asked, and writes nothing after a no', async () => {
    const h = harness({ confirm: () => false });
    expect((await make(h, [FERRY], PATH, ASSISTANT)).isError).toBe(true);
    expect([h.asks, h.files[PATH]]).toEqual([[PATH], undefined]);
  });

  it('leaves a calendar file of another program alone', async () => {
    const h = harness();
    const booking = 'BEGIN:VCALENDAR\r\nPRODID:-//Airline//EN\r\nEND:VCALENDAR\r\n';
    h.files[PATH] = booking;
    expect((await make(h, [FERRY])).isError).toBe(true);
    expect(h.files[PATH]).toBe(booking);
  });

  it.each([
    ['a day that does not exist', { ...FERRY, start: '2027-02-30T10:00' }, '`start`'],
    ['an hour that does not exist', { ...FERRY, start: '2027-06-03T25:00' }, '`start`'],
    ['an unknown zone', { ...FERRY, zone: 'Crete' }, '`zone`'],
    ['an offset for a zone', { ...FERRY, zone: '+02:00' }, '`zone`'],
    ['a day with a time', { ...FERRY, end: '2027-06-04' }, 'both days or both times'],
    ['an end before the start by the clocks of both places', { title: 'Flight', start: '2027-06-03T10:00', zone: 'America/New_York', end: '2027-06-03T15:00', end_zone: 'Europe/Berlin' }, 'before the start'],
    ['no title', { start: '2027-06-03' }, '`title`'],
  ])('names the entry with %s, and writes nothing', async (_what, entry, said) => {
    const h = harness();
    const result = await make(h, [FERRY, entry]);
    expect([result.isError, textOf(result)]).toEqual([true, expect.stringContaining(said)]);
    expect(textOf(result)).toContain('entry 2');
    expect(h.files[PATH]).toBeUndefined();
  });
});
