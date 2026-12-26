import { withEdits } from '../../../../shared/change-blocks';
import { ReviewDoc } from '../review-doc';
import { acceptPlan, waitingIn, type Waiting } from './waiting-units';

/** What is decided with one click, and what accepting it writes. */
const NOTE = '# Plan\n\nEins ist da.\n\nZwei ist hier.\n\nDrei bleibt.\n';
const SECTION = '## Vorgaben\n\nAlles in Ruhe planen.\n';

function read(note: string, ...afters: readonly (readonly [author: string, after: string])[]): ReviewDoc {
  // Each in a file of its own, as an older version left them: the store of today would not take the same twice.
  const comments = afters.flatMap(([author, after]) => {
    const seed = ReviewDoc.read('n.md', null, note);
    seed.suggestChange(note, after, author, `Weil ${author}.`);
    return seed.serialize()!.split('comments:\n')[1]!;
  });
  const head = 'mrsf_version: "1.0"\ndocument: n.md\ncomments:\n';
  return ReviewDoc.read('n.md', head + comments.join(''), note);
}
const all = (waiting: Waiting): ReadonlySet<string> => new Set(waiting.units.map(({ id }) => id));
const made = (waiting: Waiting, ids = all(waiting)): string => withEdits(waiting.now, acceptPlan(waiting, ids).edits);

describe('waitingIn', () => {
  it('cuts a change with unrelated places into proposals of their own', () => {
    const waiting = waitingIn(read(NOTE, ['A', NOTE.replace('Eins ist da', 'Eins ist dort').replace('Zwei ist hier', 'Zwei ist weg')]), NOTE);
    expect(waiting.units.map(({ words, state }) => [words.length, state])).toEqual([[1, 'open'], [1, 'open']]);
    expect(new Set(waiting.units.map(({ commentId }) => commentId)).size).toBe(1);
    expect(made(waiting, new Set([waiting.units[1]!.id]))).toBe(NOTE.replace('Zwei ist hier', 'Zwei ist weg'));
  });

  it('gives the same proposal the same id after the file was read again', () => {
    const after = NOTE.replace('da', 'dort');
    const first = read(NOTE, ['A', after]);
    const again = ReviewDoc.read('n.md', first.serialize(), NOTE);
    expect(waitingIn(again, NOTE).units[0]!.id).toBe(waitingIn(first, NOTE).units[0]!.id);
  });

  it('keeps the other places open when he wrote into one, and says what became of that one', () => {
    const review = read(NOTE, ['A', NOTE.replace('Eins ist da', 'Eins ist dort').replace('Zwei ist hier', 'Zwei ist weg')]);
    const now = NOTE.replace('Eins ist da', 'Alles anders');
    const waiting = waitingIn(review, now);
    expect(waiting.units.map(({ state }) => state).sort()).toEqual(['moved', 'open']);
    expect(made(waiting)).toBe(now.replace('Zwei ist hier', 'Zwei ist weg'));
    expect(waitingIn(review, NOTE).units.map(({ state }) => state)).toEqual(['open', 'open']);
  });

  it('shows each change as it does alone, whatever others wait beside it', () => {
    const first = NOTE.replace('Eins ist da', 'Eins ist dort').replace('Drei bleibt.', 'Drei geht.');
    const second = NOTE.replace('Zwei ist hier.', 'Etwas ganz anderes steht nun an dieser Stelle.');
    // `oldFrom` counts in the text with all of them made; the drawing does not read it.
    const places = (waiting: Waiting) => waiting.units.map(({ words, edits, places: shown, state }) => ({ words, edits, state, shown: shown.map(({ id, oldFrom, ...place }) => place) }));
    const alone = [first, second].flatMap((after) => places(waitingIn(read(NOTE, ['A', after]), NOTE)));
    const both = places(waitingIn(read(NOTE, ['A', first], ['B', second]), NOTE));
    expect(both).toHaveLength(3);
    expect(both).toEqual(expect.arrayContaining(alone));
  });

  it('sees that the note has the text already', () => {
    const at = NOTE.indexOf('Drei');
    const review = read(NOTE, ['A', `${NOTE.slice(0, at)}${SECTION}\n${NOTE.slice(at)}`]);
    const has = `${NOTE.slice(0, at)}${SECTION}\n${NOTE.slice(at)}`;
    const waiting = waitingIn(review, has);
    expect(waiting.units.map(({ state }) => state)).toEqual(['stands']);
    expect(acceptPlan(waiting, all(waiting))).toMatchObject({ edits: [], stood: 1 });
  });
});

describe('acceptPlan', () => {
  const at = NOTE.indexOf('Drei');
  const above = `${NOTE.slice(0, at)}${SECTION}\n${NOTE.slice(at)}`;
  const below = `${NOTE.slice(0, at - 1)}\n${SECTION}${NOTE.slice(at - 1)}`;

  it('puts the same section in once, also when only one of the two was accepted', () => {
    const waiting = waitingIn(read(NOTE, ['A', above], ['B', below]), NOTE);
    expect(waiting.units).toHaveLength(2);
    expect(made(waiting).split('## Vorgaben')).toHaveLength(2);
    const one = acceptPlan(waiting, new Set([waiting.units[0]!.id]));
    expect([one.settled.length, one.twins]).toEqual([2, 1]);
  });

  it('leaves out what would overwrite another accepted one', () => {
    const waiting = waitingIn(read(NOTE, ['A', NOTE.replace('Eins ist da.', 'Etwas ganz Neues.')], ['B', NOTE.replace('Eins ist da.', 'Noch etwas anderes.')]), NOTE);
    const plan = acceptPlan(waiting, all(waiting));
    expect([plan.edits.length, plan.settled.length]).toEqual([1, 1]);
  });
});

describe('a question', () => {
  const question = (old: string, now: string): string =>
    ['mrsf_version: "1.0"', 'document: n.md', 'comments:', '  - id: q', '    author: A', "    timestamp: '2026-12-26T10:00:00Z'", '    text: Wo?', '    resolved: false', '    line: 3', '    selected_text: Eins ist da.', '    x_drey_wordings:', '      - label: Im Satz', `        selected_text: "${old}"`, '        line: 3', `        x_drey_proposed: "${now}"`, ''].join('\n');

  it('offers its answers while their passage stands, a table row without its pipes', () => {
    const [open] = waitingIn(ReviewDoc.read('n.md', question('Eins ist da.', '| 2023 | Rügen |'), NOTE), NOTE).questions;
    expect(open).toMatchObject({ id: 'q', from: 8, to: 20, answers: [{ label: 'Im Satz', text: '2023, Rügen', edit: { from: 8, to: 20 } }] });
    const [gone] = waitingIn(ReviewDoc.read('n.md', question('Vier.', 'Fünf.'), NOTE), NOTE).questions;
    expect(gone!.answers[0]!.edit).toBeNull();
  });
});
