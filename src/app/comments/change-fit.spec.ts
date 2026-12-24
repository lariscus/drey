import { describe, expect, it } from 'vitest';
import { ChangeSet } from '@codemirror/state';
import { contextOf, MrsfSidecar, rangeOf, type ChangePlace } from '../../../shared/review';
import { confirmedPlaces, placeKey } from './change-fit';
import { ReviewDoc } from './review-doc';

const withEdits = (text: string, edits: readonly { from: number; to: number; insert: string }[]): string =>
  [...edits].sort((a, b) => b.from - a.from || b.to - a.to).reduce((acc, edit) => acc.slice(0, edit.from) + edit.insert + acc.slice(edit.to), text);

/** The one open change `base` → `after` makes, read back from its sidecar against `buffer`. */
function changeOf(base: string, after: string, buffer = base): { doc: ReviewDoc; id: string } {
  const seed = ReviewDoc.read('n.md', null, base);
  seed.suggestChange(base, after, 'Pia', 'Why.');
  const doc = ReviewDoc.read('n.md', seed.serialize(), buffer);
  return { doc, id: doc.threads().find((t) => t.root.type === 'suggestion')!.root.id };
}

describe('a change is confirmed where it acts (D-280)', () => {
  it('an insertion after a line and a change inside that line act apart: the change fits (a list)', () => {
    const base = '- a b c\n- d e\n';
    const after = '- a X c\n- new\n- d e\n';
    const { doc, id } = changeOf(base, after);
    expect(doc.threads()[0]!.places.map((place) => place.status)).not.toContain('detached');
    expect(withEdits(base, doc.changesFor(id, base)!)).toBe(after);
  });

  it('the same in prose', () => {
    const base = 'Alpha beta gamma.\nDelta.\n';
    const after = 'Alpha BETA gamma.\nNew.\nDelta.\n';
    const { doc, id } = changeOf(base, after);
    expect(withEdits(base, doc.changesFor(id, base)!)).toBe(after);
  });

  it.each([
    ['an insertion beside a changed line', 'One two three.\nFour five.\n', 'One 2 three.\nAdded line.\nFour five.\n'],
    ['unrelated sentences with insertions', 'A cat sat. A dog ran.\n\nThe end is near.\n', 'A black cat sat. A dog ran fast.\n\nThe end is here. Truly.\n'],
    ['the deletion of a whole line', 'Keep.\nDrop this line.\nKeep too.\n', 'Keep.\nKeep too.\n'],
    ['a change at the end without a final newline', 'First line.\nLast words here', 'First line.\nLast changed words there'],
    ['a hard-wrapped list item', '- item one is\n  wrapped here and red.\n', '- item two is\n  wrapped here and blue.\n'],
    ['a quote over two lines', '> quoted one is\n> wrapped and red.\n', '> quoted two is\n> wrapped and blue.\n'],
  ])('round trip: %s — every place applied gives exactly the proposed text', (_name, base, after) => {
    const { doc, id } = changeOf(base, after);
    expect(withEdits(base, doc.changesFor(id, base)!)).toBe(after);
  });
});

describe('a place is confirmed where it was, never where its words merely occur (D-280)', () => {
  const BASE = 'Es dauert zwei Tage.\n\nWir brauchen zwei Leute.\n';
  const AFTER = BASE.replace('dauert zwei', 'dauert drei');

  it('the owner wrote over the word: the same word elsewhere does not take the change, it is detached', () => {
    const edited = BASE.replace('dauert zwei', 'dauert vier');
    const { doc, id } = changeOf(BASE, AFTER, edited);
    expect(doc.threads()[0]!.place.status).toBe('detached');
    expect(doc.changesFor(id, edited)).toBeNull();
  });

  it('in the tab: the mark collapses, the change is not re-anchored onto the other word', () => {
    const { doc, id } = changeOf(BASE, AFTER);
    const at = BASE.indexOf('zwei');
    const edited = BASE.replace('dauert zwei', 'dauert vier');
    // Selecting "zwei" and typing "vier" collapses the mark at its start.
    expect(doc.applyMapped(doc.marks().map((m) => ({ ...m, from: at, to: at })))).toBe(true);
    doc.reanchorAll(edited);
    expect(doc.changesFor(id, edited)).toBeNull();
    expect(doc.marks()).toEqual([]);
  });

  it('unsaved lines above: a change stays where the editor carried it, across a reload of the sidecar', () => {
    const { doc, id } = changeOf(BASE, AFTER);
    const intro = 'Neu oben.\n\n';
    doc.applyMapped(doc.marks().map((m) => ({ ...m, from: m.from + intro.length, to: m.to + intro.length })));
    const reloaded = ReviewDoc.read('n.md', doc.serialize(), `${intro}${BASE}`, doc);
    expect(withEdits(`${intro}${BASE}`, reloaded.changesFor(id, `${intro}${BASE}`)!)).toBe(`${intro}${AFTER}`);
  });

  it('confirmedPlaces takes the carried place, else the recorded one, else none ("zwei" stands twice)', () => {
    const place: ChangePlace = { selected_text: 'zwei', line: 1, end_line: 1, start_column: 10, end_column: 14, proposed: 'drei', insertAfter: false, ...contextOf(BASE, 10, 14) };
    const of = placeKey(place);
    expect(confirmedPlaces([place], BASE)).toEqual([{ status: 'exact', from: 10, to: 14, of }]);
    expect(confirmedPlaces([place], `xx${BASE}`, [{ status: 'exact', from: 12, to: 16, of }])).toEqual([{ status: 'exact', from: 12, to: 16, of }]);
    // A position found for another place is not this place's.
    expect(confirmedPlaces([place], `xx${BASE}`, [{ status: 'exact', from: 12, to: 16 }])).toBeNull();
    expect(confirmedPlaces([place], `xx\nEs dauert zwei Tage. Es dauert zwei Tage.\n`)).toBeNull();
  });
});

describe('a change that cannot be placed comes back when its text stands again', () => {
  const BASE = 'Es dauert zwei Tage.\n\nWir brauchen zwei Leute.\n';
  const AFTER = BASE.replace('dauert zwei', 'dauert drei');

  it('refused at Accept after a line was added above, then the edit undone: placed again where it was carried, nothing written', () => {
    const { doc, id } = changeOf(BASE, AFTER);
    const before = doc.serialize();
    const intro = 'Neu.\n';
    const shifted = `${intro}${BASE}`;
    doc.applyMapped(doc.marks().map((m) => ({ ...m, from: m.from + intro.length, to: m.to + intro.length })));
    // The owner types inside the place ("zwei" -> "zwxei"): the mark grows with it, the text no longer stands.
    const at = shifted.indexOf('zwei') + 2;
    const typed = shifted.slice(0, at) + 'x' + shifted.slice(at);
    doc.applyMapped(doc.marks().map((m) => ({ ...m, to: m.to + 1 })));
    expect(doc.changesFor(id, typed)).toBeNull();
    expect(doc.hasWaiting).toBe(true);
    // The recorded place is a line off, and the one "zwei" left is unrelated: only the carried position, moved by the undo, brings it back.
    const undo = ChangeSet.of([{ from: at, to: at + 1 }], typed.length);
    doc.mapWaiting((pos, assoc) => undo.mapPos(pos, assoc));
    expect(doc.recheck(shifted)).toBe(true);
    expect(doc.hasWaiting).toBe(false);
    expect(withEdits(shifted, doc.changesFor(id, shifted)!)).toBe(`${intro}${AFTER}`);
    expect(doc.serialize()).toBe(before);
  });

  it('a paragraph cut and pasted elsewhere: detached while it is gone, placed again where it was pasted', () => {
    const base = 'Erster Absatz bleibt.\n\nDieser Satz wird verschoben.\n\nLetzter Absatz.\n';
    const { doc, id } = changeOf(base, base.replace('wird verschoben', 'ist verschoben'));
    const cut = base.replace('Dieser Satz wird verschoben.\n\n', '');
    expect(doc.applyMapped(doc.marks().map((m) => ({ ...m, from: 21, to: 21 })))).toBe(true);
    doc.reanchorAll(cut);
    expect(doc.marks()).toEqual([]);
    const pasted = `${cut}\nDieser Satz wird verschoben.\n`;
    expect(doc.recheck(pasted)).toBe(true);
    expect(withEdits(pasted, doc.changesFor(id, pasted)!)).toBe(pasted.replace('wird verschoben', 'ist verschoben'));
  });
});

describe('a change stays placeable when its text only moved', () => {
  const BASE = 'Es dauert zwei Tage.\n\nDie Planung braucht zwei Leute.\n';
  const AFTER = BASE.replace('Die Planung braucht zwei Leute.', 'Die Planung braucht drei Leute und einen Tag.');

  it('(a) the session restores an unsaved buffer with a line added above; the sidecar is read with no editor positions', () => {
    const restored = `Notiz von gestern.\n${BASE}`;
    const { doc, id } = changeOf(BASE, AFTER, restored);
    expect(doc.threads()[0]!.place.status).toBe('exact');
    expect(withEdits(restored, doc.changesFor(id, restored)!)).toBe(`Notiz von gestern.\n${AFTER}`);
  });

  it('(b) another program added a line above — read with the tab closed, and in an open tab through a whole-document replace', () => {
    const outside = `# Titel\n\n${BASE}`;
    const closed = changeOf(BASE, AFTER, outside);
    expect(withEdits(outside, closed.doc.changesFor(closed.id, outside)!)).toBe(`# Titel\n\n${AFTER}`);
    const { doc, id } = changeOf(BASE, AFTER);
    // setContent replaces everything: every mark collapses to the start, then the service re-places.
    expect(doc.applyMapped(doc.marks().map((m) => ({ ...m, from: 0, to: 0 })))).toBe(true);
    doc.reanchorAll(outside);
    expect(withEdits(outside, doc.changesFor(id, outside)!)).toBe(`# Titel\n\n${AFTER}`);
  });

  it('(d) a change arrives in a tab where the owner typed above it after it was written', () => {
    const seed = ReviewDoc.read('n.md', null, BASE);
    const open = ReviewDoc.read('n.md', null, BASE);
    seed.suggestChange(BASE, AFTER, 'Pia', 'Why.');
    const typed = `Eben getippt.\n${BASE}`;
    const doc = ReviewDoc.read('n.md', seed.serialize(), typed, open);
    const id = doc.threads()[0]!.root.id;
    expect(withEdits(typed, doc.changesFor(id, typed)!)).toBe(`Eben getippt.\n${AFTER}`);
  });

  it('(e) a collapsed position is never written into the sidecar on save', () => {
    const { doc } = changeOf(BASE, AFTER);
    const before = doc.serialize();
    doc.applyMapped(doc.marks().map((m) => ({ ...m, from: 0, to: 0 })));
    expect(doc.syncLineFields(BASE)).toBe(false);
    expect(doc.serialize()).toBe(before);
  });

  it('a place found again by its unique text is recorded there at the next save', () => {
    const moved = `Neu.\n\n${BASE}`;
    const { doc } = changeOf(BASE, AFTER, moved);
    expect(doc.syncLineFields(moved)).toBe(true);
    const read = MrsfSidecar.parse(doc.serialize()!);
    const root = read.ok ? read.sidecar.comments()[0]! : undefined;
    const at = rangeOf(moved, root!)!;
    expect(moved.slice(at.from, at.to)).toBe(root!.selected_text);
  });
});

describe('a word that occurs twice is found again by its context when its line moved', () => {
  const BASE = 'Es dauert zwei Tage.\n\nWir brauchen zwei Leute.\n';
  const AFTER = BASE.replace('brauchen zwei', 'brauchen drei');
  const placedText = (doc: ReviewDoc, id: string, text: string): string => withEdits(text, doc.changesFor(id, text)!);

  it('a restored session with an unsaved line above: read with no editor positions', () => {
    const restored = `Notiz.\n${BASE}`;
    const { doc, id } = changeOf(BASE, AFTER, restored);
    expect(placedText(doc, id, restored)).toBe(`Notiz.\n${AFTER}`);
  });

  it('another program added a line above while the tab was closed', () => {
    const outside = `# Titel\n\n${BASE}`;
    const { doc, id } = changeOf(BASE, AFTER, outside);
    expect(placedText(doc, id, outside)).toBe(`# Titel\n\n${AFTER}`);
  });

  it('another program added a line above while the tab was open: the whole document is replaced, every mark collapses', () => {
    const outside = `# Titel\n\n${BASE}`;
    const { doc, id } = changeOf(BASE, AFTER);
    expect(doc.applyMapped(doc.marks().map((m) => ({ ...m, from: 0, to: 0 })))).toBe(true);
    doc.reanchorAll(outside);
    expect(placedText(doc, id, outside)).toBe(`# Titel\n\n${AFTER}`);
  });

  it('a place of a sidecar written before (no context) is found at its recorded place, and carries its context from the next save', () => {
    const old = MrsfSidecar.create('n.md');
    const fields = { author: 'Pia', timestamp: 't', text: 'Why.', resolved: false, type: 'suggestion', line: 3, end_line: 3 } as const;
    old.add({ ...fields, id: 's1', selected_text: 'Leute', start_column: 18, end_column: 23, x_drey_proposed: 'Menschen' });
    const menschen = BASE.replace('Leute', 'Menschen');
    const doc = ReviewDoc.read('n.md', old.toString(), BASE);
    expect(placedText(doc, 's1', BASE)).toBe(menschen);
    expect(ReviewDoc.read('n.md', old.toString(), `Neu.\n${BASE}`).threads()[0]!.place.status).toBe('detached');
    expect(doc.syncLineFields(BASE)).toBe(true);
    const healed = MrsfSidecar.parse(doc.serialize()!);
    expect(healed.ok && healed.sidecar.find('s1')).toMatchObject({ x_drey_before: 'Wir brauchen zwei ', x_drey_after: '.' });
    expect(placedText(ReviewDoc.read('n.md', doc.serialize(), `Neu.\n${BASE}`), 's1', `Neu.\n${BASE}`)).toBe(`Neu.\n${menschen}`);
    // A word that occurs twice in an old place: detached, Reject stays, rather than a guess that the next save locks in.
    const twice = MrsfSidecar.create('n.md');
    twice.add({ ...fields, id: 's2', selected_text: 'zwei', start_column: 13, end_column: 17, x_drey_proposed: 'drei' });
    expect(ReviewDoc.read('n.md', twice.toString(), BASE).threads()[0]!.place.status).toBe('detached');
  });
});

describe('a settled change is placed as before', () => {
  it('an accepted change whose text is gone is no detached card under *Show resolved* while its passage can be found', () => {
    const base = 'Es dauert zwei Tage und eine Nacht.\n';
    const after = 'Es dauert drei Tage und zwei Nächte.\n';
    const { doc, id } = changeOf(base, after);
    doc.settle(id, 'accepted');
    const reopened = ReviewDoc.read('n.md', doc.serialize(), after);
    expect(reopened.settledMarks().map((mark) => mark.id)).toEqual([id]);
  });
});
