import { MrsfSidecar, placesOf, proposeTrackedChanges, writeChange } from '../../../shared/review';
import { ReviewDoc } from './review-doc';

/**
 * D-280 (fourth review): a carried position belongs to the place it was found for, not to an
 * index — after a change keeps its id with a place taken back (R4), a position never passes to whatever place now
 * stands at its index.
 */
const withEdits = (text: string, edits: readonly { from: number; to: number; insert: string }[]): string =>
  [...edits].sort((a, b) => b.from - a.from || b.to - a.to).reduce((acc, edit) => acc.slice(0, edit.from) + edit.insert + acc.slice(edit.to), text);

const PATH = 'n.md';

/** The one open change of `doc`. */
const openId = (doc: ReviewDoc): string => doc.threads().find((t) => t.root.type === 'suggestion' && !t.root.resolved)!.root.id;

/** `doc`'s open change accepted into `buffer`. */
const accepted = (doc: ReviewDoc, buffer: string): string => withEdits(buffer, doc.changesFor(openId(doc), buffer)!);

describe('a carried position goes only to the place it was found for', () => {
  const BASE = 'Herr Müller kommt heute.\n\nFrau Müller geht morgen.\n';
  const BOTH = BASE.replace('Herr Müller', 'Herr Meier').replace('Frau Müller', 'Frau Schmidt');
  const ONLY_B = BASE.replace('Frau Müller', 'Frau Schmidt');

  it('the ask takes a place back: the change keeps its id, and its one place is found at its own text', () => {
    const sidecar = MrsfSidecar.create(PATH);
    const first = writeChange(sidecar, BASE, proposeTrackedChanges(BASE, BOTH), { author: 'Pia', why: 'Names.' });
    const loaded = ReviewDoc.read(PATH, sidecar.toString(), BASE);
    expect(loaded.placesOf(first.id!).map((at) => BASE.slice(at.from, at.to))).toEqual(['Müller', 'Müller']);
    const second = writeChange(sidecar, BASE, proposeTrackedChanges(BASE, ONLY_B), { author: 'Pia', why: 'Names.', ask: new Set([first.id!]) });
    expect(second.takenBack).toBe(1);
    const reloaded = ReviewDoc.read(PATH, sidecar.toString(), BASE, loaded);
    expect(openId(reloaded)).toBe(first.id);
    expect(placesOf(sidecar.find(first.id!)!).map((place) => place.proposed)).toEqual(['Schmidt']);
    expect(accepted(reloaded, BASE)).toBe(ONLY_B);
  });

  // D-286: a later call of hers over a place of her change supersedes it whole; the new change has its own id.
  const LATER_BASE = 'Heute. Herr Müller kommt.\n\nFrau Müller geht.\n';
  const LATER_FIRST = 'Morgen. Herr Meier kommt.\n\nFrau Schmidt geht.\n';
  const LATER_SECOND = 'Herr Meier kommt.\n\nFrau Schmidt geht.\n';

  it('a later call supersedes her change whole: no position of the old change passes to the new one, which stands at its own text', () => {
    const sidecar = MrsfSidecar.create(PATH);
    const first = writeChange(sidecar, LATER_BASE, proposeTrackedChanges(LATER_BASE, LATER_FIRST), { author: 'Pia', why: 'One.' });
    const loaded = ReviewDoc.read(PATH, sidecar.toString(), LATER_BASE);
    const second = writeChange(sidecar, LATER_BASE, proposeTrackedChanges(LATER_BASE, LATER_SECOND), { author: 'Pia', why: 'Two.' });
    expect(second.superseded.map((s) => s.id)).toEqual([first.id]);
    const reloaded = ReviewDoc.read(PATH, sidecar.toString(), LATER_BASE, loaded);
    expect(openId(reloaded)).toBe(second.id);
    expect(accepted(reloaded, LATER_BASE)).toBe(LATER_SECOND);
  });

  it('the SDK path: ReviewDoc.suggest re-places after the store superseded the change', () => {
    const doc = ReviewDoc.read(PATH, null, LATER_BASE);
    doc.suggestChange(LATER_BASE, LATER_FIRST, 'Pia', 'One.');
    const firstId = openId(doc);
    expect(doc.placesOf(firstId)).toHaveLength(3);
    doc.suggestChange(LATER_BASE, LATER_SECOND, 'Pia', 'Two.');
    expect(openId(doc)).not.toBe(firstId);
    expect(accepted(doc, LATER_BASE)).toBe(LATER_SECOND);
  });

  it('an unchanged change keeps its carried positions across a reload, and after a save that records them', () => {
    const seed = ReviewDoc.read(PATH, null, BASE);
    seed.suggestChange(BASE, BOTH, 'Pia', 'Names.');
    const loaded = ReviewDoc.read(PATH, seed.serialize(), BASE);
    // A line typed above, unsaved: the editor carried both places down by it.
    const typed = `Neu oben.\n${BASE}`;
    loaded.applyMapped(loaded.marks().map((mark) => ({ ...mark, from: mark.from + 10, to: mark.to + 10 })));
    const reloaded = ReviewDoc.read(PATH, seed.serialize(), typed, loaded);
    expect(reloaded.placesOf(openId(reloaded)).map((at) => at.from)).toEqual(loaded.placesOf(openId(loaded)).map((at) => at.from));
    expect(accepted(reloaded, typed)).toBe(`Neu oben.\n${BOTH}`);
    // Saved: the places are recorded where they stand, and the positions still belong to them.
    expect(reloaded.syncLineFields(typed)).toBe(true);
    const again = ReviewDoc.read(PATH, reloaded.serialize(), typed, reloaded);
    expect(accepted(again, typed)).toBe(`Neu oben.\n${BOTH}`);
  });

  it('D-282: after a save the positions belong to the places as recorded then, so a twin line cannot take the change', () => {
    const LINE = 'Herr Müller kommt heute.\n';
    const seed = ReviewDoc.read(PATH, null, LINE);
    seed.suggestChange(LINE, LINE.replace('Müller', 'Meier'), 'Pia', 'Name.');
    const loaded = ReviewDoc.read(PATH, seed.serialize(), LINE);
    // A line typed above, then saved: the place is recorded on line 2 and its position re-keyed (`rekeyed`).
    const saved = `Neu oben.\n${LINE}`;
    loaded.applyMapped(loaded.marks().map((mark) => ({ ...mark, from: mark.from + 10, to: mark.to + 10 })));
    expect(loaded.syncLineFields(saved)).toBe(true);
    // Unsaved: an identical twin line typed above the original, on the recorded line 2 with the recorded context.
    const twin = `Neu oben.\n${LINE}${LINE}`;
    loaded.applyMapped(loaded.marks().map((mark) => ({ ...mark, from: mark.from + LINE.length, to: mark.to + LINE.length })));
    const reloaded = ReviewDoc.read(PATH, loaded.serialize(), twin, loaded);
    expect(accepted(reloaded, twin)).toBe(`Neu oben.\n${LINE}${LINE.replace('Müller', 'Meier')}`);
  });

  it('D-281: a change of the ask that lost a place keeps its carried position, though the owner typed beside it before the reload', () => {
    const sidecar = MrsfSidecar.create(PATH);
    const first = writeChange(sidecar, BASE, proposeTrackedChanges(BASE, BOTH), { author: 'Pia', why: 'Names.' });
    const loaded = ReviewDoc.read(PATH, sidecar.toString(), BASE);
    // A line typed above, unsaved; the next call of the ask reads that buffer and takes the first place back.
    const above = `Neu oben.\n${BASE}`;
    loaded.applyMapped(loaded.marks().map((mark) => ({ ...mark, from: mark.from + 10, to: mark.to + 10 })));
    const second = writeChange(sidecar, above, proposeTrackedChanges(above, above.replace('Frau Müller', 'Frau Schmidt')), {
      author: 'Pia',
      why: 'Names.',
      ask: new Set([first.id!]),
      editor: loaded.editorPlaces(),
    });
    expect(second.shrunk).toEqual([first.id]);
    // Before the reload he typed right after the kept place: its recorded context no longer reads there.
    const beside = above.replace('geht morgen.', 'geht morgen früh.');
    const reloaded = ReviewDoc.read(PATH, sidecar.toString(), beside, loaded);
    expect(accepted(reloaded, beside)).toBe(beside.replace('Frau Müller', 'Frau Schmidt'));
  });
});
