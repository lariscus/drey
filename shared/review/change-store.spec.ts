import { describe, expect, it } from 'vitest';
import { suggestionsInTheWay, writeChange } from './change-store';
import { MrsfSidecar } from './mrsf-sidecar';
import { contextOf } from './place-fit';
import { isSuggestion, placesOf, type MrsfComment } from './mrsf-types';
import { reanchor } from './reanchor';
import { applySuggestion } from './suggestions';
import { proposeTrackedChanges } from './tracked-changes';

// The board's concept (req-654, board 1); the store's rules are ADR-0124's.
const NOTE = [
  '# CSV export',
  '',
  '## Goal',
  '',
  'The owner exports the board as a CSV file.',
  '',
  '## Format',
  '',
  'Columns: id, title, stage. Separator: comma.',
  '',
  '## Not in scope',
  '',
  'Import.',
  '',
].join('\n');

const AFTER = NOTE.replace('a CSV file.', 'a CSV file, from the Work view and from the phone.')
  .replace('stage.', 'stage, persona.')
  .replace('comma.', 'semicolon, so Excel opens it in German locales.');

describe('writeChange — one call is one change, with its reason (req-830)', () => {
  const WHY = 'The note says a timer but never how long.';
  const file = 'docs/concepts/csv-export.md';
  const call = (sidecar: MrsfSidecar, after: string, why = WHY, ask?: ReadonlySet<string>) =>
    writeChange(sidecar, NOTE, proposeTrackedChanges(NOTE, after), { author: 'Pia', why, ask });
  const open = (sidecar: MrsfSidecar) => sidecar.comments().filter((c) => isSuggestion(c) && !c.resolved);
  const only = (sidecar: MrsfSidecar): MrsfComment => {
    const [one] = open(sidecar);
    if (one === undefined) {
      throw new Error('no open change');
    }
    return one;
  };
  const texts = (comment: MrsfComment) => placesOf(comment).map((place) => place.proposed);
  /** The change with every place applied, last first, as Accept does. */
  const accepted = (text: string, comment: MrsfComment): string =>
    placesOf(comment)
      .map((place) => ({ place, at: reanchor(text, place) }))
      .map(({ place, at }) => ({ from: at.from!, to: at.to!, proposed: place.proposed, insertAfter: place.insertAfter }))
      .sort((a, b) => b.from - a.from)
      .reduce((acc, c) => applySuggestion(acc, c, { id: 'x', author: '', timestamp: '', text: '', resolved: false, x_drey_proposed: c.proposed, ...(c.insertAfter ? { x_drey_insert: 'after' as const } : {}) }), text);

  it('R1: the places of a call are one change — the reason its text, the first place its anchor, the rest in x_drey_places', () => {
    const sidecar = MrsfSidecar.create(file);
    const written = call(sidecar, AFTER);
    expect(written).toEqual({ id: expect.any(String), places: 3, superseded: [], takenBack: 0, gone: [], shrunk: [], refusedBy: [], heldBy: [], reasonsKept: [] });
    const change = only(sidecar);
    expect(change).toMatchObject({ type: 'suggestion', author: 'Pia', text: WHY, resolved: false });
    expect(placesOf(change).map((p) => [p.proposed, p.insertAfter])).toEqual(proposeTrackedChanges(NOTE, AFTER).map((p) => [p.proposed, p.insertAfter]));
    expect(change.x_drey_places).toHaveLength(2);
  });

  it('round-trips through the file, and accepting every place gives the proposed text', () => {
    const sidecar = MrsfSidecar.create(file);
    call(sidecar, AFTER);
    const read = MrsfSidecar.parse(sidecar.toString());
    const change = read.ok ? read.sidecar.comments()[0] : undefined;
    expect(change && placesOf(change)).toEqual(placesOf(only(sidecar)));
    expect(accepted(NOTE, only(sidecar))).toBe(AFTER);
  });

  it('D-286 A: her call over one place of her three-place change supersedes it whole; its other places are no longer proposed', () => {
    const sidecar = MrsfSidecar.create(file);
    const first = call(sidecar, AFTER);
    sidecar.add({ id: 'reply', author: 'Robert', timestamp: 't', text: 'Not comma.', resolved: false, reply_to: first.id! });
    const second = call(sidecar, NOTE.replace('comma.', 'tab.'), 'Tab is what Excel reads here.');
    expect(second).toMatchObject({ places: 1, superseded: [{ id: first.id, places: 3, untouched: 2 }], heldBy: [] });
    expect(second.id).not.toBe(first.id);
    // The earlier change is settled as it was: its places, reason and reply stay, and none of it is proposed any more.
    expect(sidecar.find(first.id!)).toMatchObject({ resolved: true, x_drey_outcome: 'superseded', text: WHY });
    expect(texts(sidecar.find(first.id!)!)).toEqual([', from the Work view and from the phone', ', persona', 'semicolon, so Excel opens it in German locales']);
    expect(sidecar.find('reply')?.reply_to).toBe(first.id);
    // The one open change is the call's text, with the superseded reason kept before its own.
    expect(only(sidecar)).toMatchObject({ id: second.id, text: `${WHY}\nTab is what Excel reads here.` });
    expect(texts(only(sidecar))).toEqual(['tab']);
    expect(accepted(NOTE, only(sidecar))).toBe(NOTE.replace('comma.', 'tab.'));
  });

  it('D-286 A: a call that remakes her whole change supersedes it, and the new change carries both reasons', () => {
    const sidecar = MrsfSidecar.create(file);
    const first = call(sidecar, NOTE.replace('comma.', 'tab.'));
    const second = call(sidecar, NOTE.replace('comma.', 'semicolon.'), 'Semicolon, as Excel expects it here.');
    expect(second).toMatchObject({ places: 1, superseded: [{ id: first.id, places: 1, untouched: 0 }] });
    expect(open(sidecar).map((c) => [c.id, c.text, texts(c)])).toEqual([[second.id, `${WHY}\nSemicolon, as Excel expects it here.`, ['semicolon']]]);
  });

  it('D-286 A: a call over two of her change’s three places supersedes it whole, the third untouched and no longer proposed', () => {
    const sidecar = MrsfSidecar.create(file);
    const first = call(sidecar, AFTER);
    const second = call(sidecar, NOTE.replace('stage.', 'stage, owner.').replace('comma.', 'tab.'), 'Owner and tab, as asked.');
    expect(second).toMatchObject({ places: 2, superseded: [{ id: first.id, places: 3, untouched: 1 }] });
    expect(texts(only(sidecar))).toEqual([', owner', 'tab']);
    expect(only(sidecar).text).toBe(`${WHY}\nOwner and tab, as asked.`);
  });

  it('a second reason is a second change beside the first', () => {
    const sidecar = MrsfSidecar.create(file);
    call(sidecar, NOTE.replace('comma.', 'tab.'));
    const second = call(sidecar, NOTE.replace('Import.', 'Import, until there is an importer.'), 'The cut is named.');
    expect(second).toMatchObject({ id: expect.any(String), superseded: [] });
    expect(open(sidecar).map((c) => c.text)).toEqual([WHY, 'The cut is named.']);
    expect(texts(open(sidecar)[1]!)).toEqual([', until there is an importer']);
  });

  it('R4: an ask’s changes follow its text — a place the model took back goes, with the change when none is left', () => {
    const sidecar = MrsfSidecar.create(file);
    const first = call(sidecar, AFTER);
    const ask = new Set([first.id!]);
    const kept = NOTE.replace('a CSV file.', 'a CSV file, from the Work view and from the phone.').replace('stage.', 'stage, persona.');
    const second = call(sidecar, kept, WHY, ask);
    expect(second).toMatchObject({ id: null, takenBack: 1, gone: [], shrunk: [first.id], superseded: [] });
    expect(texts(only(sidecar))).toEqual([', from the Work view and from the phone', ', persona']);
    const third = call(sidecar, NOTE, WHY, ask);
    expect(third).toMatchObject({ takenBack: 2, gone: [first.id!] });
    expect(open(sidecar)).toEqual([]);
  });

  it('R4: a place the ask changed is that call’s — a new change with the new reason, the rest of the old one kept', () => {
    const sidecar = MrsfSidecar.create(file);
    const first = call(sidecar, AFTER);
    const fixed = AFTER.replace('from the Work view and from the phone', 'from the Work view and from the phone app');
    const second = call(sidecar, fixed, 'The phone needs its app named.', new Set([first.id!]));
    // The ask's own change is never met by its next call: R4 takes the place back, nothing is superseded.
    expect(second).toMatchObject({ id: expect.any(String), takenBack: 1, superseded: [] });
    expect(open(sidecar).map((c) => [c.text, c.id === first.id])).toEqual([
      [WHY, true],
      ['The phone needs its app named.', false],
    ]);
    expect(texts(sidecar.find(first.id!)!)).toEqual([', persona', 'semicolon, so Excel opens it in German locales']);
    expect(texts(sidecar.find(second.id!)!)).toEqual([', from the Work view and from the phone app']);
  });

  it('a settled change is never touched: its record stays when the ask takes its places back, and when it asks there again', () => {
    const sidecar = MrsfSidecar.create(file);
    const first = call(sidecar, NOTE.replace('comma.', 'tab.'));
    const second = call(sidecar, NOTE.replace('Import.', 'Import, until there is an importer.'), 'The cut is named.');
    const ask = new Set([first.id!, second.id!]);
    sidecar.update(first.id!, { resolved: true, x_drey_outcome: 'accepted' });
    sidecar.update(second.id!, { resolved: true, x_drey_outcome: 'rejected', x_drey_handed: true });
    // The ask's text is the note: neither place is proposed any more — a settled change is not taken back.
    expect(call(sidecar, NOTE, WHY, ask)).toMatchObject({ id: null, takenBack: 0, gone: [] });
    // The ask asks for the rejected place again: a new change; the record of the rejected one stays.
    expect(call(sidecar, NOTE.replace('Import.', 'Import now.'), 'Import now, as you asked.', ask)).toMatchObject({ id: expect.any(String), takenBack: 0, gone: [] });
    const read = MrsfSidecar.parse(sidecar.toString());
    const records = read.ok ? read.sidecar.comments() : [];
    expect(records.map((c) => [c.id === first.id || c.id === second.id, c.resolved, c.x_drey_outcome, c.x_drey_handed ?? false])).toEqual([
      [true, true, 'accepted', false],
      [true, true, 'rejected', true],
      [false, false, undefined, false],
    ]);
    expect(texts(records[0]!)).toEqual(['tab']);
    expect(texts(records[1]!)).toEqual([', until there is an importer']);
    expect(open(sidecar).map(texts)).toEqual([[' now']]);
  });

  it('D-286 B: a call over another author’s open change is refused, and the file stays byte for byte as it was', () => {
    const sidecar = MrsfSidecar.create(file);
    const review = writeChange(sidecar, NOTE, proposeTrackedChanges(NOTE, NOTE.replace('comma.', 'tab.').replace('Import.', 'Import, later.')), {
      author: 'Architecture review',
      why: 'Tab, and a later import.',
    });
    sidecar.add({ id: 'r1', author: 'owner', timestamp: '2026-12-15T10:00:00Z', text: 'Why tab?', resolved: false, reply_to: review.id! });
    const before = sidecar.toString();
    // Over one place of it, and over that place together with a free one: refused whole either way.
    for (const after of [NOTE.replace('comma.', 'semicolon.'), NOTE.replace('comma.', 'semicolon.').replace('The owner', 'The user')]) {
      const pia = call(sidecar, after, 'Semicolon it is.');
      expect(pia).toMatchObject({ id: null, places: 0, superseded: [], refusedBy: [] });
      expect(pia.heldBy.map((h) => [h.comment.id, h.passage])).toEqual([[review.id, 'comma']]);
      expect(sidecar.toString()).toBe(before);
    }
    // Elsewhere in the note Pia's call goes through, and the reviewer's change stays open beside it.
    expect(call(sidecar, NOTE.replace('The owner', 'The user'), 'User.')).toMatchObject({ id: expect.any(String), heldBy: [] });
    expect(sidecar.find(review.id!)).toMatchObject({ resolved: false });
  });

  it('D-286 B: within an ask, a new place over another author’s change refuses the call, and the ask’s own change stays', () => {
    const sidecar = MrsfSidecar.create(file);
    const first = call(sidecar, NOTE.replace('title', 'name'), 'Name.');
    writeChange(sidecar, NOTE, proposeTrackedChanges(NOTE, NOTE.replace('Import.', 'Import, later.')), { author: 'UX review', why: 'Later.' });
    const before = sidecar.toString();
    const pia = call(sidecar, NOTE.replace('title', 'name').replace('Import.', 'Export.'), 'Export.', new Set([first.id!]));
    expect(pia.heldBy.map((h) => [h.comment.author, h.passage])).toEqual([['UX review', 'Import']]);
    expect(sidecar.toString()).toBe(before);
    expect(sidecar.find(first.id!)).toMatchObject({ resolved: false });
  });

  it('a suggestion Drey’s store did not write (another tool’s, or by hand) is never touched: the call is refused, nothing written', () => {
    const sidecar = MrsfSidecar.create(file);
    const line = NOTE.split('\n').indexOf('Columns: id, title, stage. Separator: comma.') + 1;
    sidecar.add({ id: 'f1', author: 'robert', timestamp: 't', text: 'Tab?', resolved: false, type: 'suggestion', selected_text: 'comma', line, end_line: line, start_column: 38, end_column: 43 });
    const before = sidecar.toString();
    const pia = call(sidecar, NOTE.replace('comma.', 'semicolon.'), 'Semicolon.');
    expect(pia).toMatchObject({ id: null, superseded: [], heldBy: [] });
    expect(pia.refusedBy.map((c) => c.id)).toEqual(['f1']);
    expect(sidecar.toString()).toBe(before);
    // Elsewhere in the note the call goes through, and the foreign suggestion stays as it was.
    expect(call(sidecar, NOTE.replace('Import.', 'Export.'), 'Export.')).toMatchObject({ id: expect.any(String), refusedBy: [] });
    expect(sidecar.find('f1')).toMatchObject({ resolved: false, author: 'robert' });
  });

  it('every place records its context, the first on the comment and the others in x_drey_places', () => {
    const sidecar = MrsfSidecar.create(file);
    call(sidecar, AFTER);
    const places = placesOf(only(sidecar));
    expect(only(sidecar).x_drey_places!.every((place) => place.x_drey_before !== undefined && place.x_drey_after !== undefined)).toBe(true);
    for (const place of places) {
      const at = reanchor(NOTE, place);
      expect([place.before, place.after]).toEqual(Object.values(contextOf(NOTE, at.from!, at.to!)));
    }
    expect(places[1]!.before).toBe('Columns: id, title, ');
  });

  it('an open change that cannot be placed meets nothing: a dead place elsewhere never makes a call supersede it', () => {
    const sidecar = MrsfSidecar.create(file);
    const old = writeChange(sidecar, NOTE, proposeTrackedChanges(NOTE, NOTE.replace('comma.', 'tab.')), { author: 'UX review', why: 'Tab.' });
    // The line was split since, and "comma." now stands twice — at neither recorded position, so the change is not placed.
    const now = NOTE.replace('stage. Separator: comma.', 'stage.\nSeparator: comma.').replace('Import.', 'Import by comma.');
    const pia = writeChange(sidecar, now, proposeTrackedChanges(now, now.replace('Separator: comma.', 'Separator: semicolon.')), { author: 'Pia', why: 'Semicolon.' });
    expect(pia.id).not.toBeNull();
    expect(pia).toMatchObject({ superseded: [], heldBy: [] });
    expect(sidecar.find(old.id!)?.resolved).toBe(false);
  });

  it('D-286 A: a call that meets two earlier changes of hers supersedes both whole — named, not removed', () => {
    const sidecar = MrsfSidecar.create(file);
    const first = call(sidecar, NOTE.replace('title', 'name'), 'Name.');
    const second = call(sidecar, NOTE.replace('stage', 'phase').replace('Import.', 'Export.'), 'Phase, and export.');
    expect(open(sidecar)).toHaveLength(2);
    const third = call(sidecar, NOTE.replace('title, stage', 'label, step'), 'Label and step.');
    expect(third.superseded).toEqual([
      { id: first.id, places: 1, untouched: 0 },
      { id: second.id, places: 2, untouched: 1 },
    ]);
    expect(third.gone).toEqual([]);
    for (const id of [first.id!, second.id!]) {
      expect(sidecar.find(id)).toMatchObject({ resolved: true, x_drey_outcome: 'superseded' });
    }
    // "Export." went with the second change: only the third call's text is proposed.
    expect(open(sidecar).map((c) => [c.id, c.text, texts(c)])).toEqual([[third.id, 'Name.\nPhase, and export.\nLabel and step.', ['label, step']]]);
  });

  it('D-286 B: the refusal names the passage of the place it met, not the change’s first place', () => {
    const sidecar = MrsfSidecar.create(file);
    writeChange(sidecar, NOTE, proposeTrackedChanges(NOTE, AFTER), { author: 'Architecture review', why: 'Three places.' });
    const pia = call(sidecar, NOTE.replace('comma.', 'tab.'), 'Tab.');
    expect(pia.heldBy.map((h) => h.passage)).toEqual(['comma']);
  });

  describe('the refusal comes before anything is written (D-286)', () => {
    /** Her change from an earlier ask on "title", and the passage "comma" held by `hold`. */
    const scene = (hold: (sidecar: MrsfSidecar) => void) => {
      const sidecar = MrsfSidecar.create(file);
      const mine = call(sidecar, NOTE.replace('title', 'name'), 'Name.');
      hold(sidecar);
      return { sidecar, mine: mine.id!, before: sidecar.toString() };
    };
    // One call over both: her own change (would be superseded) and the held passage.
    const both = NOTE.replace('title', 'label').replace('comma.', 'tab.');

    it('her own change and another author’s change met together: refused, the file byte for byte, her change open', () => {
      const { sidecar, mine, before } = scene((s) => {
        writeChange(s, NOTE, proposeTrackedChanges(NOTE, NOTE.replace('comma.', 'semicolon.')), { author: 'UX review', why: 'Semicolon.' });
      });
      const pia = call(sidecar, both, 'Label and tab.');
      expect(pia).toMatchObject({ id: null, superseded: [], takenBack: 0 });
      expect(pia.heldBy).toHaveLength(1);
      expect(sidecar.toString()).toBe(before);
      expect(sidecar.find(mine)).toMatchObject({ resolved: false });
      expect(sidecar.find(mine)?.x_drey_outcome).toBeUndefined();
    });

    it('her own change and a foreign suggestion met together: refused, the file byte for byte, her change open', () => {
      const line = NOTE.split('\n').indexOf('Columns: id, title, stage. Separator: comma.') + 1;
      const { sidecar, mine, before } = scene((s) => {
        s.add({ id: 'f1', author: 'robert', timestamp: 't', text: 'Tab?', resolved: false, type: 'suggestion', selected_text: 'comma', line, end_line: line, start_column: 38, end_column: 43 });
      });
      const pia = call(sidecar, both, 'Label and tab.');
      expect(pia).toMatchObject({ id: null, superseded: [], heldBy: [] });
      expect(pia.refusedBy.map((c) => c.id)).toEqual(['f1']);
      expect(sidecar.toString()).toBe(before);
      expect(sidecar.find(mine)).toMatchObject({ resolved: false });
    });
  });

  it('a reviewer is refused over any place of another author’s open change (req-829 R6)', () => {
    const sidecar = MrsfSidecar.create(file);
    const review = writeChange(sidecar, NOTE, proposeTrackedChanges(NOTE, NOTE.replace('comma.', 'tab.').replace('Import.', 'Import, later.')), {
      author: 'Architecture review',
      why: 'Tab, and a later import.',
    });
    const other = proposeTrackedChanges(NOTE, NOTE.replace('Import.', 'Import now.'));
    expect(suggestionsInTheWay(sidecar, NOTE, other, { author: 'UX review' }).map((c) => c.id)).toEqual([review.id]);
    expect(suggestionsInTheWay(sidecar, NOTE, other, { author: 'Architecture review' })).toEqual([]);
    expect(suggestionsInTheWay(sidecar, NOTE, proposeTrackedChanges(NOTE, NOTE.replace('The owner exports', 'The user exports')), { author: 'UX review' })).toEqual([]);
  });

  it('a call without places leaves the sidecar as it is', () => {
    const sidecar = MrsfSidecar.create(file);
    call(sidecar, AFTER);
    const before = sidecar.toString();
    expect(call(sidecar, NOTE)).toMatchObject({ id: null, places: 0, superseded: [] });
    expect(sidecar.toString()).toBe(before);
  });
});

