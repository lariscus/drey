/** What the helper outside Drey does with everything that can lie on the disk: its columns of `docs/architecture/capabilities/updating/own-versions/states.md`. Windows only. */
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { onWindows, useHelperBench } from '../../test-support/own-versions-helper';
import { statesOf } from '../../test-support/own-versions-states';

const { appFile, ran, boxes, change, put, order, helper, start, versions } = useHelperBench();
const note = (name: string, text: string): void => writeFileSync(path.join(versions(), name), text);

/** The version that runs is the one that worked; `installer`: its own is kept. */
function worked(installer: boolean): void {
  order('way-back.json', { id: 'none', ...(installer ? { setup: 'own' } : {}), more: { change: null } });
}

/** Another version runs than the one that worked. */
function newer(): void {
  const report = order('way-back.json', { id: 'two', setup: 'older' });
  writeFileSync(appFile('older.report'), report);
}

function installs(more: { exit?: string; removes?: boolean; reports?: boolean } = {}): void {
  put('drey');
  const report = order('order.json', { id: 'one', setup: 'setup' });
  if (more.exit !== undefined) writeFileSync(appFile('setup.exit'), more.exit);
  if (more.removes === true) writeFileSync(appFile('setup.removes'), appFile('drey.exe'));
  if (more.reports === true) writeFileSync(appFile('setup.report'), report);
}

interface Outcome {
  readonly ends: number;
  /** Heading and buttons of each box. */
  readonly boxes: readonly (string | RegExp)[];
  /** How often the installers ran: of the change, of the version that runs, of the one that worked. */
  readonly installed?: Partial<Record<'setup' | 'own' | 'older', number>>;
  /** The change that lies there afterwards. */
  readonly change?: string;
}

type Row = readonly [lay: () => void, answers: readonly number[], Outcome];

const GONE = 'gone|broke off|Again,Close';
const ENTRY: Readonly<Record<string, Row>> = {
  'worked': [() => (put('drey'), worked(true)), [0], { ends: 0, boxes: ['did not start|no report|Again,Close'], installed: { own: 1 } }],
  'worked-gone': [() => (worked(true), order('order.json', { id: 'one', setup: 'setup' }), rmSync(path.join(versions(), 'change.json'))), [0, 1], { ends: 0, boxes: [GONE, GONE], installed: { own: 1 } }],
  'worked-gone-no-installer': [() => worked(false), [0], { ends: 0, boxes: ['gone|no installer|Close'] }],
  'newer': [() => (put('drey'), newer()), [0], { ends: 0, boxes: [/^Go back\?\|/], installed: { older: 1 }, change: 'two' }],
  'newer-gone': [newer, [0, 1], { ends: 0, boxes: [/^Go back\?\|/, GONE], installed: { older: 1 }, change: 'two' }],
  'notes-unreadable': [() => (put('drey'), newer(), note('state.json', '{')), [1], { ends: 0, boxes: [/^Go back\?\|/] }],
  'way-back-unreadable': [() => (put('drey'), note('way-back.json', '{')), [], { ends: 1, boxes: [/^The change of versions is not finished\|.*way-back\.json cannot be read/] }],
};

const HELPER: Readonly<Record<string, Row>> = {
  'install-ran': [() => (installs(), newer()), [1, 0], { ends: 0, boxes: ['did not start|no report|Back,Wait,Log', 'did not start|no report|Back,Wait,Log'], installed: { setup: 1, older: 1 }, change: 'two' }],
  'install-cancelled': [() => installs({ exit: '2' }), [], { ends: 0, boxes: [], installed: { setup: 1 } }],
  'install-broke-off': [() => installs({ exit: '2', removes: true }), [2], { ends: 0, boxes: ['gone|broke off|Again,Back,Close'], installed: { setup: 1 }, change: 'one' }],
  'drey-stays-open': [installs, [], { ends: 1, boxes: ['still open||Close'] }],
  'change-unreadable': [() => (installs(), note('change.json', '{')), [], { ends: 1, boxes: [/^not finished\|.*change\.json cannot be read/] }],
  'order-unreadable': [() => (installs(), note('order.json', '{')), [], { ends: 1, boxes: [/^The change of versions is not finished\|.*order\.json cannot be read/], change: 'one' }],
};

async function goesOn(args: readonly string[], [lay, answers, wanted]: Row): Promise<void> {
  lay();
  note('answers', answers.join('\n'));
  expect(await helper(...args)).toBe(wanted.ends);
  expect(boxes()).toEqual(wanted.boxes.map((one) => (typeof one === 'string' ? one : expect.stringMatching(one))));
  const { setup = 0, own = 0, older = 0 } = wanted.installed ?? {};
  expect({ setup: ran('setup').length, own: ran('own').length, older: ran('older').length }).toEqual({ setup, own, older });
  const text = existsSync(path.join(versions(), 'change.json'));
  if (wanted.change !== undefined) expect(change()).toMatchObject({ id: wanted.change });
  else if (!wanted.boxes.some((one) => String(one).includes('change\\.json'))) expect(text).toBe(false);
}

describe('the entry in the Start menu', () => {
  it('is tested with every state the page names', () => expect(Object.keys(ENTRY)).toEqual(statesOf('The entry')));

  it.each(Object.entries(ENTRY))('goes on: %s', async (_, row) => {
    if (onWindows) await goesOn(['-Back'], row);
  }, 60_000);
});

describe('the helper of a change', () => {
  it('is tested with every state the page names', () => expect(Object.keys(HELPER)).toEqual(statesOf('The helper goes on')));

  it.each(Object.entries(HELPER))('goes on: %s', async (name, row) => {
    if (!onWindows) return;
    if (name !== 'drey-stays-open') return goesOn(['-Change'], row);
    put('open');
    writeFileSync(appFile('open.stays'), '');
    await goesOn(['-Change', '-Drey', String(start(appFile('open.exe')).pid)], row);
    rmSync(appFile('open.stays'));
  }, 60_000);
});
