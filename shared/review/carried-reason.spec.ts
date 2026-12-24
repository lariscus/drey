import { describe, expect, it } from 'vitest';
import { carriedReason } from './carried-reason';
import { writeChange } from './change-store';
import { MrsfSidecar } from './mrsf-sidecar';
import { isSuggestion, MRSF_TEXT_MAX, type MrsfComment } from './mrsf-types';
import { proposeTrackedChanges } from './tracked-changes';

// req-975: a change that replaces earlier changes of its author on the same passage keeps
// their reasons, oldest first, then its own; the reason is user data (German in the owner's vault), no label words.
const NOTE = ['# CSV-Export', '', 'Spalten: id, Titel, Phase. Trenner: Komma.', '', 'Import.', ''].join('\n');
const file = 'docs/csv-export.md';

const call = (sidecar: MrsfSidecar, after: string, why: string, options: { author?: string; ask?: ReadonlySet<string> } = {}) =>
  writeChange(sidecar, NOTE, proposeTrackedChanges(NOTE, after), { author: options.author ?? 'Pia', why, ask: options.ask });
const open = (sidecar: MrsfSidecar): MrsfComment[] => sidecar.comments().filter((c) => isSuggestion(c) && !c.resolved);
const comment = (id: string, text: string, timestamp = '2026-12-15T10:00:00.000Z'): MrsfComment => ({ id, author: 'Pia', timestamp, text, resolved: false });

describe('carriedReason', () => {
  const textOf = (earlier: readonly MrsfComment[], why: string): string => carriedReason(earlier, why).text;

  it('puts each earlier reason on its own line, oldest first, then the new one; no label words', () => {
    const earlier = [comment('b', 'Zweiter Grund.', '2026-12-15T10:00:02.000Z'), comment('a', 'Erster Grund.', '2026-12-15T10:00:01.000Z')];
    expect(carriedReason(earlier, 'Neuer Grund.')).toEqual({ text: 'Erster Grund.\nZweiter Grund.\nNeuer Grund.', kept: ['b', 'a'] });
  });

  it('equal times keep the order the changes came in (the sidecar\'s); a timestamp that does not parse counts as the oldest', () => {
    expect(textOf([comment('a', 'Eins.'), comment('b', 'Zwei.')], 'Neu.')).toBe('Eins.\nZwei.\nNeu.');
    expect(textOf([comment('b', 'Zwei.'), comment('a', 'Eins.')], 'Neu.')).toBe('Zwei.\nEins.\nNeu.');
    expect(textOf([comment('a', 'Datiert.'), comment('b', 'Ohne Zeit.', ''), comment('c', 'Kaputt.', 'gestern')], 'Neu.')).toBe('Ohne Zeit.\nKaputt.\nDatiert.\nNeu.');
  });

  it('repeats no reason: one equal to the new one after trimming, or one kept already, goes; an empty one adds nothing', () => {
    expect(carriedReason([comment('a', '  Neuer Grund. ')], 'Neuer Grund.')).toEqual({ text: 'Neuer Grund.', kept: ['a'] });
    expect(textOf([comment('a', 'Alt.'), comment('b', 'Alt.\nMittel.')], 'Neu.')).toBe('Alt.\nMittel.\nNeu.');
    expect(carriedReason([comment('a', ''), comment('b', '  \n ')], 'Neu.')).toEqual({ text: 'Neu.', kept: [] });
    expect(textOf([], 'Neu.')).toBe('Neu.');
  });

  it('blank lines inside a reason go, a repeated line stays once, and a line equal to the new reason moves to its place at the end', () => {
    expect(carriedReason([comment('a', 'Erstens.\n\nZweitens.\nErstens.\nNeu.')], 'Neu.')).toEqual({ text: 'Erstens.\nZweitens.\nNeu.', kept: ['a'] });
  });

  it('a call without a reason gets the earlier ones alone; over the MRSF limit the oldest give way, the new reason stays whole', () => {
    expect(textOf([comment('a', 'Alt.')], '')).toBe('Alt.');
    const long = 'x'.repeat(MRSF_TEXT_MAX - 10);
    expect(carriedReason([comment('a', 'Uralt.', '2026-12-15T09:00:00.000Z'), comment('b', long)], 'Neu.')).toEqual({ text: `${long}\nNeu.`, kept: ['b'] });
    expect(carriedReason([comment('a', 'Alt.')], long + long)).toEqual({ text: long + long, kept: [] });
  });

  it('a reason that lost only some of its lines to the limit is not counted as kept', () => {
    // "Kurz." and the long line do not both fit before the new reason: the older line ("Kurz.") gives way.
    const long = 'y'.repeat(MRSF_TEXT_MAX - 14);
    const result = carriedReason([comment('a', `Kurz.\n${long}`)], 'Neuer Grund');
    expect(result.text).toBe(`${long}\nNeuer Grund`);
    expect(result.kept).toEqual([]);
  });
});

describe('writeChange keeps the reason of the change it replaces', () => {
  it('superseded: her change of an earlier ask on the same passage gives its reason to the new one', () => {
    const sidecar = MrsfSidecar.create(file);
    const first = call(sidecar, NOTE.replace('Komma.', 'Tab.'), 'Excel liest Tab.');
    const second = call(sidecar, NOTE.replace('Komma.', 'Semikolon.'), 'Semikolon, wie Excel es hier erwartet.');
    expect(second).toMatchObject({ superseded: [{ id: first.id }], reasonsKept: [first.id] });
    expect(open(sidecar).map((c) => c.text)).toEqual(['Excel liest Tab.\nSemikolon, wie Excel es hier erwartet.']);
    // The superseded change itself is never rewritten.
    expect(sidecar.find(first.id!)).toMatchObject({ resolved: true, x_drey_outcome: 'superseded', text: 'Excel liest Tab.' });
  });

  it('R4: three rewrites of one sentence within one ask keep each reason once, in order', () => {
    const sidecar = MrsfSidecar.create(file);
    let ask = new Set<string>();
    const ids: string[] = [];
    for (const [word, why] of [['Tab.', 'Grund eins.'], ['Semikolon.', 'Grund zwei.'], ['Pipe.', 'Grund drei.']] as const) {
      const written = call(sidecar, NOTE.replace('Komma.', word), why, { ask });
      expect(written.superseded).toEqual([]);
      ask = new Set([...ask, written.id!].filter((id) => !written.gone.includes(id)));
      ids.push(written.id!);
    }
    expect(open(sidecar).map((c) => [c.id, c.text])).toEqual([[ids[2], 'Grund eins.\nGrund zwei.\nGrund drei.']]);
    // The change taken back whole is gone from the sidecar; its reason lives on in the change that replaced it.
    expect(sidecar.find(ids[0]!)).toBeUndefined();
  });

  it('a reason equal to the new one is not repeated, and an empty earlier reason adds nothing', () => {
    const same = MrsfSidecar.create(file);
    call(same, NOTE.replace('Komma.', 'Tab.'), ' Excel braucht es so. ');
    call(same, NOTE.replace('Komma.', 'Semikolon.'), 'Excel braucht es so.');
    expect(open(same).map((c) => c.text)).toEqual(['Excel braucht es so.']);

    const empty = MrsfSidecar.create(file);
    const first = call(empty, NOTE.replace('Komma.', 'Tab.'), 'Weg damit.');
    empty.update(first.id!, { text: '' });
    const second = call(empty, NOTE.replace('Komma.', 'Semikolon.'), 'Semikolon.');
    expect(second.reasonsKept).toEqual([]);
    expect(open(empty).map((c) => c.text)).toEqual(['Semikolon.']);
  });

  it('two earlier changes met at once: the older reason first, whatever their order in the file', () => {
    const sidecar = MrsfSidecar.create(file);
    const late = call(sidecar, NOTE.replace('Titel', 'Name'), 'Name ist klarer.');
    const early = call(sidecar, NOTE.replace('Phase', 'Schritt'), 'Schritt ist kürzer.');
    sidecar.update(late.id!, { timestamp: '2026-12-15T10:00:05.000Z' });
    sidecar.update(early.id!, { timestamp: '2026-12-15T10:00:01.000Z' });
    call(sidecar, NOTE.replace('Titel, Phase', 'Bezeichnung, Stufe'), 'Beides in einem Wort.');
    expect(open(sidecar).map((c) => c.text)).toEqual(['Schritt ist kürzer.\nName ist klarer.\nBeides in einem Wort.']);
  });

  it('equal times: the sidecar decides, whether a change was superseded or taken back within the ask', () => {
    const sidecar = MrsfSidecar.create(file);
    const superseded = call(sidecar, NOTE.replace('Titel', 'Name'), 'Aus der letzten Runde.');
    const taken = call(sidecar, NOTE.replace('Phase', 'Schritt'), 'Aus dieser Runde.');
    for (const id of [superseded.id!, taken.id!]) {
      sidecar.update(id, { timestamp: '2026-12-15T10:00:00.000Z' });
    }
    const third = call(sidecar, NOTE.replace('Titel, Phase', 'Bezeichnung, Stufe'), 'Beides.', { ask: new Set([taken.id!]) });
    expect(third).toMatchObject({ superseded: [{ id: superseded.id }], gone: [taken.id], reasonsKept: [superseded.id, taken.id] });
    expect(open(sidecar).map((c) => c.text)).toEqual(['Aus der letzten Runde.\nAus dieser Runde.\nBeides.']);
  });

  it('the reason equal to the new one counts as kept; one the limit cut in part does not', () => {
    const same = MrsfSidecar.create(file);
    const first = call(same, NOTE.replace('Komma.', 'Tab.'), 'Excel braucht es so.');
    expect(call(same, NOTE.replace('Komma.', 'Semikolon.'), 'Excel braucht es so.').reasonsKept).toEqual([first.id]);

    const long = MrsfSidecar.create(file);
    const earlier = call(long, NOTE.replace('Komma.', 'Tab.'), `Kurz.\n${'y'.repeat(MRSF_TEXT_MAX - 14)}`);
    const written = call(long, NOTE.replace('Komma.', 'Semikolon.'), 'Neuer Grund');
    expect(written).toMatchObject({ superseded: [{ id: earlier.id }], reasonsKept: [] });
    expect(open(long)[0]!.text).toBe(`${'y'.repeat(MRSF_TEXT_MAX - 14)}\nNeuer Grund`);
  });

  it('a change that keeps other places keeps its own reason; only a passage replaced whole hands it on', () => {
    const sidecar = MrsfSidecar.create(file);
    const first = call(sidecar, NOTE.replace('Komma.', 'Tab.').replace('Import.', 'Import, später.'), 'Zwei Dinge.');
    const second = call(sidecar, NOTE.replace('Komma.', 'Semikolon.').replace('Import.', 'Import, später.'), 'Semikolon.', { ask: new Set([first.id!]) });
    expect(second).toMatchObject({ shrunk: [first.id], gone: [], reasonsKept: [] });
    expect(open(sidecar).map((c) => c.text)).toEqual(['Zwei Dinge.', 'Semikolon.']);
  });

  it('another author’s change is still refused, its reason and the file untouched', () => {
    const sidecar = MrsfSidecar.create(file);
    const review = call(sidecar, NOTE.replace('Komma.', 'Tab.'), 'Tab, sagt das Review.', { author: 'Architecture review' });
    const before = sidecar.toString();
    const pia = call(sidecar, NOTE.replace('Komma.', 'Semikolon.'), 'Semikolon.');
    expect(pia).toMatchObject({ id: null, superseded: [], reasonsKept: [] });
    expect(pia.heldBy.map((h) => h.comment.id)).toEqual([review.id]);
    expect(sidecar.toString()).toBe(before);
  });
});
