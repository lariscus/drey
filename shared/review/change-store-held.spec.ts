import { describe, expect, it } from 'vitest';
import { writeChange, type EditorPlaces } from './change-store';
import { MrsfSidecar } from './mrsf-sidecar';
import { isSuggestion, placesOf, type ChangePlace } from './mrsf-types';
import { placeKey, type HeldSpan } from './place-fit';
import { proposeTrackedChanges } from './tracked-changes';

/**
 * D-279, D-281, D-285: the store places an open change from where the editor holds it, keeps a place it does not
 * change as recorded, and a new call of hers replaces her change that can no longer be placed.
 */
const NOTE = ['# CSV export', '', 'Columns: id, title, stage.', '', 'Separator: comma.', '', 'Import.', ''].join('\n');
const FILE = 'docs/csv.md';

const call = (sidecar: MrsfSidecar, base: string, after: string, options: { author: string; editor?: EditorPlaces; ask?: ReadonlySet<string> }) =>
  writeChange(sidecar, base, proposeTrackedChanges(base, after), { why: 'Why.', ...options });

const openIds = (sidecar: MrsfSidecar): string[] => sidecar.comments().filter((c) => isSuggestion(c) && !c.resolved).map((c) => c.id);

/** Where `word` stands in `text` (its `nth` occurrence), as the editor holds it for place `i` of change `id`. */
const heldAt = (sidecar: MrsfSidecar, id: string, text: string, word: string, i = 0, nth = 0): HeldSpan => {
  let from = text.indexOf(word);
  for (let n = 0; n < nth; n++) {
    from = text.indexOf(word, from + 1);
  }
  return { from, to: from + word.length, of: placeKey(placesOf(sidecar.find(id)!)[i]!) };
};

describe('D-279: the store sees where the editor holds an open change', () => {
  // A change on "comma"; the owner then typed a line above and right after it, unsaved: neither the recorded line
  // nor the recorded context reads any more.
  const TYPED = `New line.\n${NOTE.replace('Separator: comma.', 'Separator: comma. Quoted')}`;

  it('her new call over it supersedes it when the editor says where it stands, and adds a second change without', () => {
    const blind = MrsfSidecar.create(FILE);
    const first = call(blind, NOTE, NOTE.replace('comma.', 'tab.'), { author: 'Pia' });
    const again = call(blind, TYPED, TYPED.replace('comma.', 'semicolon.'), { author: 'Pia' });
    expect(again.superseded).toEqual([]);
    expect(openIds(blind)).toEqual([first.id, again.id]);

    const seen = MrsfSidecar.create(FILE);
    const old = call(seen, NOTE, NOTE.replace('comma.', 'tab.'), { author: 'Pia' });
    const editor: EditorPlaces = new Map([[old.id!, [heldAt(seen, old.id!, TYPED, 'comma')]]]);
    const next = call(seen, TYPED, TYPED.replace('comma.', 'semicolon.'), { author: 'Pia', editor });
    expect(next.superseded.map((s) => s.id)).toEqual([old.id]);
    expect(openIds(seen)).toEqual([next.id]);
  });

  it("over another author's change it is refused, nothing written; without the editor's word it was written beside", () => {
    const blind = MrsfSidecar.create(FILE);
    call(blind, NOTE, NOTE.replace('comma.', 'tab.'), { author: 'UX review' });
    expect(call(blind, TYPED, TYPED.replace('comma.', 'semicolon.'), { author: 'Pia' }).heldBy).toEqual([]);

    const sidecar = MrsfSidecar.create(FILE);
    const review = call(sidecar, NOTE, NOTE.replace('comma.', 'tab.'), { author: 'UX review' });
    const before = sidecar.toString();
    const editor: EditorPlaces = new Map([[review.id!, [heldAt(sidecar, review.id!, TYPED, 'comma')]]]);
    const refused = call(sidecar, TYPED, TYPED.replace('comma.', 'semicolon.'), { author: 'Pia', editor });
    expect(refused.id).toBeNull();
    expect(refused.heldBy.map((held) => held.comment.id)).toEqual([review.id]);
    expect(sidecar.toString()).toBe(before);
  });

  it('a held position where the words do not stand is not taken', () => {
    const sidecar = MrsfSidecar.create(FILE);
    const review = call(sidecar, NOTE, NOTE.replace('comma.', 'tab.'), { author: 'UX review' });
    const editor: EditorPlaces = new Map([[review.id!, [heldAt(sidecar, review.id!, TYPED, 'Import')]]]);
    const pia = call(sidecar, TYPED, TYPED.replace('Import.', 'Import later.'), { author: 'Pia', editor });
    expect(pia.heldBy).toEqual([]);
    expect(pia.id).not.toBeNull();
  });

  it('a held position goes only to the place it was found for: a twin word after the change shrank is not taken', () => {
    const TWINS = ['# Letter', '', 'Dear Mr Müller,', '', 'Mr Müller will call.', ''].join('\n');
    const sidecar = MrsfSidecar.create(FILE);
    const review = call(sidecar, TWINS, TWINS.replaceAll('Müller', 'Meier'), { author: 'UX review' });
    // The tab held both places; then the sidecar shrank to the second one (R4) before the tab reloaded.
    const held = [heldAt(sidecar, review.id!, TWINS, 'Müller', 0, 0), heldAt(sidecar, review.id!, TWINS, 'Müller', 1, 1)];
    const second = placesOf(sidecar.find(review.id!)!)[1]!;
    sidecar.update(review.id!, {
      selected_text: second.selected_text, line: second.line, end_line: second.end_line, start_column: second.start_column,
      end_column: second.end_column, x_drey_proposed: second.proposed, x_drey_before: second.before ?? null, x_drey_after: second.after ?? null,
      x_drey_places: null,
    });
    // The owner typed a line above: only the tab still knows where the second "Müller" stands.
    const typed = `New line.\n${TWINS}`;
    const editor: EditorPlaces = new Map([[review.id!, held.map((one) => ({ ...one, from: one.from! + 10, to: one.to! + 10 }))]]);
    // Pia's call on the first "Müller" is free; by index the first held position would have placed the change there.
    const pia = call(sidecar, typed, typed.replace('Dear Mr Müller', 'Dear Mr Schmidt'), { author: 'Pia', editor });
    expect(pia.heldBy).toEqual([]);
    expect(pia.id).not.toBeNull();
    // On the second, where the change stands, it is refused.
    expect(call(sidecar, typed, typed.replace('Mr Müller will', 'Mr Schmidt will'), { author: 'Pia', editor }).heldBy.map((h) => h.comment.id)).toEqual([review.id]);
  });
});

describe('D-281: R4 keeps the places it does not take back as they are recorded', () => {
  it('the kept place keeps its words, line fields and context, whatever the buffer the call read', () => {
    const sidecar = MrsfSidecar.create(FILE);
    const both = NOTE.replace('stage.', 'stage, persona.').replace('comma.', 'semicolon.');
    const first = call(sidecar, NOTE, both, { author: 'Pia' });
    const kept = placesOf(sidecar.find(first.id!)!)[1]!;
    // The owner typed a line above since: the second call of the ask reads that buffer and takes the first place back.
    const typed = `New line.\n${NOTE}`;
    const second = call(sidecar, typed, typed.replace('comma.', 'semicolon.'), { author: 'Pia', ask: new Set([first.id!]) });
    expect(second.shrunk).toEqual([first.id]);
    const who = ({ selected_text, line, end_line, start_column, end_column, before, after, proposed, insertAfter }: ChangePlace) => ({
      selected_text, line, end_line, start_column, end_column, before, after, proposed, insertAfter,
    });
    expect(placesOf(sidecar.find(first.id!)!).map(who)).toEqual([who(kept)]);
  });
});

describe('D-285: asking again replaces her change that can no longer be placed', () => {
  // The owner rewrote the word under the change: it is detached, only Reject is left for it.
  const EDITED = NOTE.replace('Separator: comma.', 'Separator: commas.');

  it('her call on that passage supersedes it, at its recorded place', () => {
    const sidecar = MrsfSidecar.create(FILE);
    const old = call(sidecar, NOTE, NOTE.replace('comma.', 'tab.'), { author: 'Pia' });
    const next = call(sidecar, EDITED, EDITED.replace('commas.', 'semicolons.'), { author: 'Pia' });
    expect(next.superseded).toEqual([{ id: old.id, places: 1, untouched: 0 }]);
    expect(openIds(sidecar)).toEqual([next.id]);
  });

  it('or where the editor last held it', () => {
    const sidecar = MrsfSidecar.create(FILE);
    const old = call(sidecar, NOTE, NOTE.replace('comma.', 'tab.'), { author: 'Pia' });
    const moved = `Intro.\n\n${EDITED}`;
    const editor: EditorPlaces = new Map([[old.id!, [{ ...heldAt(sidecar, old.id!, moved, 'commas') }]]]);
    const next = call(sidecar, moved, moved.replace('commas.', 'semicolons.'), { author: 'Pia', editor });
    expect(next.superseded.map((s) => s.id)).toEqual([old.id]);
  });

  it('its recorded range is not where it was once lines were added above: a call on the text there now leaves it open', () => {
    const sidecar = MrsfSidecar.create(FILE);
    const old = call(sidecar, NOTE, NOTE.replace('comma.', 'tab.'), { author: 'Pia' });
    // Two lines above move the recorded line and columns onto "Columns: id, title, stage."; the word is rewritten.
    const moved = `Intro.\n\n${NOTE.replace('Separator: comma.', 'Separator: pipe.')}`;
    const { line, start_column, end_column } = placesOf(sidecar.find(old.id!)!)[0]!;
    expect({ line, start_column, end_column }).toMatchObject({ line: 5 });
    const next = call(sidecar, moved, moved.replace('Columns: id, title, stage.', 'Columns: id, name, stage, owner.'), { author: 'Pia' });
    expect(next.superseded).toEqual([]);
    expect(openIds(sidecar)).toEqual([old.id, next.id]);
  });

  it('a call elsewhere leaves it open; another author’s detached change neither refuses nor is superseded', () => {
    const sidecar = MrsfSidecar.create(FILE);
    const mine = call(sidecar, NOTE, NOTE.replace('comma.', 'tab.'), { author: 'Pia' });
    const elsewhere = call(sidecar, EDITED, EDITED.replace('Import.', 'Import later.'), { author: 'Pia' });
    expect(elsewhere.superseded).toEqual([]);
    expect(openIds(sidecar)).toEqual([mine.id, elsewhere.id]);

    const other = MrsfSidecar.create(FILE);
    const review = call(other, NOTE, NOTE.replace('comma.', 'tab.'), { author: 'UX review' });
    const pia = call(other, EDITED, EDITED.replace('commas.', 'semicolons.'), { author: 'Pia' });
    expect(pia).toMatchObject({ superseded: [], heldBy: [] });
    expect(openIds(other)).toEqual([review.id, pia.id]);
  });
});
