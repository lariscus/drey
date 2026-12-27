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
    expect(waiting.units.map(({ seen, state }) => [seen.length, state])).toEqual([[1, 'open'], [1, 'open']]);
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
    const places = (waiting: Waiting) => waiting.units.map(({ seen, edits, places: shown, state }) => ({ words: seen.map(({ words }) => words), edits, state, shown: shown.map(({ id, oldFrom, ...place }) => place) }));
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

  it('does not take the same words elsewhere for the text it brings', () => {
    const note = 'Er kam an dem Tag spät.\n\nWir gehen heute los.\n\nEnde.\n';
    const review = read(note, ['A', note.replace('heute', 'an dem Tag')]);
    expect(waitingIn(review, note.replace('heute', 'morgen')).units.map(({ state }) => state)).toEqual(['moved']);
    expect(waitingIn(read(note, ['A', note.replace('heute', 'an dem Tag')]), note.replace('heute', 'an dem Tag')).units.map(({ state }) => state)).toEqual(['stands']);
  });

  it('knows whole paragraphs he put in himself, beside where they belong and nowhere else', () => {
    const [old, brought] = ['Zwei ist hier.', 'Etwas ganz anderes steht nun an dieser Stelle.'];
    const with_ = (now: string): string[] => waitingIn(read(NOTE, ['A', NOTE.replace(old, brought)]), now).units.map(({ state }) => state);
    expect(with_(NOTE.replace(`${old}\n\nDrei bleibt.`, `${brought}\n\nDrei geht.`))).toEqual(['stands']);
    expect(with_(`${NOTE.replace(old, 'Ganz fort.')}\nVier.\n\nFünf.\n\n${brought}\n`)).toEqual(['moved']);
  });

  it('gives two places of one change no common words to take', () => {
    const place = (words: string, brought: string, at: number): string[] => [`selected_text: ${words}`, 'line: 1', 'end_line: 1', `start_column: ${at}`, `end_column: ${at + words.length}`, `x_drey_proposed: ${brought}`];
    const file = ['mrsf_version: "1.0"', 'document: n.md', 'comments:', '  - id: s', '    author: A', "    timestamp: '2026-12-26T10:00:00Z'", '    text: Weil.', '    type: suggestion', '    resolved: false', ...place('aaa bbb', 'ONE', 0).map((line) => `    ${line}`), '    x_drey_places:', ...place('bbb ccc', 'TWO', 4).map((line, i) => `      ${i === 0 ? '-' : ' '} ${line}`), ''];
    expect(waitingIn(ReviewDoc.read('n.md', file.join('\n'), 'aaa bbb ccc\n'), 'aaa bbb ccc\n').units.map(({ state, edits }) => [state, edits.length]).sort()).toEqual([['moved', 0], ['open', 1]]);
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

  it('writes two changes that only move blank lines each for itself', () => {
    const waiting = waitingIn(read(NOTE, ['A', NOTE.replace('# Plan\n', '# Plan\n\n')], ['B', NOTE.replace('hier.\n', 'hier.\n\n')]), NOTE);
    const plan = acceptPlan(waiting, all(waiting));
    expect([plan.settled.length, plan.edits.length, plan.twins]).toEqual([2, 2, 0]);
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

  it('says what an answer elsewhere replaces, and which one only takes away', () => {
    const answer = (old: string, now: string) => waitingIn(ReviewDoc.read('n.md', question(old, now).replace(/(x_drey_wordings:[^]*)line: 3/, `$1line: ${old.startsWith('Zwei') ? 5 : 3}`), NOTE), NOTE).questions[0]!.answers[0]!;
    expect(answer('Eins ist da.', 'Eins ist dort.')).toMatchObject({ text: 'Eins ist dort.', old: null });
    expect(answer('ist da', 'war da')).toMatchObject({ text: 'war da', old: null });
    expect(answer('Zwei ist hier.', 'Zwei ist weg.')).toMatchObject({ text: 'Zwei ist weg.', old: 'Zwei ist hier.' });
    expect(answer('Eins ist da.', '')).toMatchObject({ text: '', old: 'Eins ist da.' });
  });
});
