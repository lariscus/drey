import { describe, expect, it } from 'vitest';
import { MrsfSidecar } from '../../../shared/review';
import { commentAge, linkSegments } from './comment-format';
import { ReviewDoc } from './review-doc';

const NOTE = [
  '# Nutty-Express',
  '',
  'Mouse or arrow keys move the basket; space collects the nut. On a phone you tap the basket.',
  '',
  '## Sound',
  '',
  'Soft forest ambience and a click per hit.',
].join('\n');

function rangeOf(text: string, needle: string): { from: number; to: number } {
  const from = text.indexOf(needle);
  return { from, to: from + needle.length };
}

describe('ReviewDoc', () => {
  it('adds a comment with MRSF line fields and the selected text, and serializes it', () => {
    const doc = ReviewDoc.read('notes/game.md', null, NOTE);
    const id = doc.addComment(rangeOf(NOTE, 'space collects the nut'), 'Robert', 'Space is Pause already.', NOTE);
    const read = MrsfSidecar.parse(doc.serialize()!);
    expect(read.ok && read.sidecar.documentPath).toBe('notes/game.md');
    expect(read.ok && read.sidecar.find(id)).toMatchObject({
      author: 'Robert',
      line: 3,
      end_line: 3,
      start_column: 37,
      end_column: 59,
      selected_text: 'space collects the nut',
      resolved: false,
    });
    expect(doc.marks()).toEqual([{ id, kind: 'comment', ...rangeOf(NOTE, 'space collects the nut'), tracked: true }]);
  });

  it('threads replies, hides resolved threads from the marks, and drops the file with the last comment', () => {
    const doc = ReviewDoc.read('a.md', null, NOTE);
    const id = doc.addComment(rangeOf(NOTE, 'click per hit'), 'Robert', 'Too loud?', NOTE);
    doc.reply(id, 'Assistant', 'A soft click.');
    expect(doc.threads()[0].replies.map((r) => r.text)).toEqual(['A soft click.']);
    doc.setResolved(id, true);
    expect(doc.marks()).toEqual([]);
    doc.remove(doc.threads()[0].replies[0].id);
    doc.remove(id);
    expect(doc.serialize()).toBeNull();
  });

  it('re-anchors on load and lists a detached thread first', () => {
    const seed = ReviewDoc.read('a.md', null, NOTE);
    const kept = seed.addComment(rangeOf(NOTE, 'click per hit'), 'H', 'kept', NOTE);
    const gone = seed.addComment(rangeOf(NOTE, 'On a phone you tap the basket.'), 'H', 'gone', NOTE);
    const edited = `Intro.\n\n${NOTE.replace(' On a phone you tap the basket.', '')}`;
    const doc = ReviewDoc.read('a.md', seed.serialize(), edited);
    expect(doc.threads().map((t) => [t.root.id, t.place.status])).toEqual([
      [gone, 'detached'],
      [kept, 'exact'],
    ]);
    expect(doc.marks()[0]).toMatchObject(rangeOf(edited, 'click per hit'));
  });

  it('brings line fields up to date on save and records anchored_text, never selected_text', () => {
    const doc = ReviewDoc.read('a.md', null, NOTE);
    const id = doc.addComment(rangeOf(NOTE, 'click per hit'), 'H', 'x', NOTE);
    const saved = `Intro.\n\n${NOTE.replace('click per hit', 'click on every hit')}`;
    const moved = rangeOf(saved, 'click on every hit');
    expect(doc.applyMapped([{ id, kind: 'comment', ...moved }])).toBe(false);
    expect(doc.syncLineFields(saved)).toBe(true);
    const comment = doc.comments()[0];
    expect(comment).toMatchObject({ line: 9, selected_text: 'click per hit', anchored_text: 'click on every hit' });
    expect(doc.syncLineFields(saved)).toBe(false);
  });

  it('reports a collapsed passage so the caller re-anchors', () => {
    const doc = ReviewDoc.read('a.md', null, NOTE);
    const id = doc.addComment(rangeOf(NOTE, 'click per hit'), 'H', 'x', NOTE);
    expect(doc.applyMapped([{ id, kind: 'comment', from: 5, to: 5 }])).toBe(true);
  });

  it('shows a sidecar of another major version as a failure and refuses to change it', () => {
    const doc = ReviewDoc.read('a.md', 'mrsf_version: "2.0"\ndocument: a.md\ncomments: []\n', NOTE);
    expect(doc.failure).toMatchObject({ reason: 'version', version: '2.0' });
    expect(doc.writable).toBe(false);
    expect(() => doc.reply('x', 'H', 'y')).toThrow();
  });
});

describe('comment format', () => {
  const now = Date.parse('2026-11-20T12:00:00Z');

  it('reads ages as now, minutes, hours, days, then a date', () => {
    expect(commentAge('2026-11-20T11:59:30Z', now)).toEqual({ kind: 'now' });
    expect(commentAge('2026-11-20T11:20:00Z', now)).toEqual({ kind: 'minutes', count: 40 });
    expect(commentAge('2026-11-20T11:00:00Z', now)).toEqual({ kind: 'hours', count: 1 });
    expect(commentAge('2026-11-19T11:00:00Z', now)).toEqual({ kind: 'days', count: 1 });
    expect(commentAge('2026-11-16T11:00:00Z', now)?.kind).toBe('date');
    expect(commentAge('yesterday', now)).toBeNull();
  });

  it('makes http links clickable and leaves the rest plain', () => {
    expect(linkSegments('See https://sidemark.org/spec. Thanks')).toEqual([
      { text: 'See ' },
      { text: 'https://sidemark.org/spec', href: 'https://sidemark.org/spec' },
      { text: '. Thanks' },
    ]);
  });
});

describe('ReviewDoc — a change in several places (req-830)', () => {
  const CONCEPT = ['# CSV export', '', '## Goal', '', 'The owner exports the board as a CSV file.', '', '## Format', '', 'Columns: id, title, stage. Separator: comma.', ''].join('\n');
  const PROPOSED = CONCEPT.replace('CSV file.', 'CSV file, from the phone.').replace('stage.', 'stage, persona.').replace('comma.', 'semicolon.');
  const intro = 'Intro.\n\n';
  const shifted = (marks: ReturnType<ReviewDoc['marks']>, by: number) => marks.map((m) => ({ ...m, from: m.from! + by, to: m.to! + by }));
  const withEdits = (text: string, edits: readonly { from: number; to: number; insert: string }[]): string =>
    [...edits].sort((a, b) => b.from - a.from).reduce((acc, edit) => acc.slice(0, edit.from) + edit.insert + acc.slice(edit.to), text);

  it('marks every place of one change under its id, and accepting them all gives the proposed text', () => {
    const doc = ReviewDoc.read('c.md', null, CONCEPT);
    expect(doc.suggestChange(CONCEPT, PROPOSED, 'Pia', 'Why.').places).toBe(3);
    const marks = doc.marks();
    expect(marks.map((m) => m.kind)).toEqual(['suggestion', 'suggestion', 'suggestion']);
    expect(new Set(marks.map((m) => m.id)).size).toBe(1);
    const [thread] = doc.threads();
    expect(thread?.places).toHaveLength(3);
    expect(withEdits(CONCEPT, doc.changesFor(thread!.root.id, CONCEPT)!)).toBe(PROPOSED);
    doc.settle(thread!.root.id, 'accepted');
    expect(doc.changesFor(thread!.root.id, CONCEPT)).toBeNull();
    expect(doc.marks()).toEqual([]);
  });

  it('follows its places through an edit, and is detached as a whole once one passage is gone', () => {
    const doc = ReviewDoc.read('c.md', null, CONCEPT);
    doc.suggestChange(CONCEPT, PROPOSED, 'Pia', 'Why.');
    const id = doc.threads()[0]!.root.id;
    const before = doc.changesFor(id, CONCEPT)!.map((edit) => edit.from);
    expect(doc.applyMapped(shifted(doc.marks(), intro.length))).toBe(false);
    expect(doc.changesFor(id, `${intro}${CONCEPT}`)!.map((edit) => edit.from)).toEqual(before.map((from) => from + intro.length));
    const gone = `${intro}${CONCEPT.replace('Separator: comma.', '')}`;
    const reopened = ReviewDoc.read('c.md', doc.serialize(), gone);
    expect(reopened.threads()[0]?.places.map((place) => place.status)).toEqual(['detached', 'detached', 'detached']);
    expect(reopened.marks()).toEqual([]);
    expect(reopened.changesFor(id, gone)).toBeNull();
  });

  it('brings the line fields of every place up to date on save, once', () => {
    const doc = ReviewDoc.read('c.md', null, CONCEPT);
    doc.suggestChange(CONCEPT, PROPOSED, 'Pia', 'Why.');
    const id = doc.threads()[0]!.root.id;
    doc.applyMapped(shifted(doc.marks(), intro.length));
    expect(doc.syncLineFields(`${intro}${CONCEPT}`)).toBe(true);
    const read = MrsfSidecar.parse(doc.serialize()!);
    const change = read.ok ? read.sidecar.find(id) : undefined;
    expect(change?.line).toBe(7);
    expect(change?.x_drey_places?.map((place) => place.line)).toEqual([11, 11]);
    expect(doc.syncLineFields(`${intro}${CONCEPT}`)).toBe(false);
  });

  describe('what the lane shows (req-831)', () => {
    it('a settled thread is a mark at its first place, flagged settled: a card in the lane, nothing in the text', () => {
      const doc = ReviewDoc.read('a.md', null, NOTE);
      const comment = doc.addComment(rangeOf(NOTE, 'click per hit'), 'Robert', 'Too loud?', NOTE);
      const change = doc.suggestChange(NOTE, NOTE.replace('space collects the nut', 'click collects the nut').replace('basket; space', 'sack; click'), 'Pia', 'Click is the word.').places;
      expect(change).toBeGreaterThan(0);
      expect(doc.settledMarks()).toEqual([]);
      doc.setResolved(comment, true);
      expect(doc.settledMarks()).toEqual([{ id: comment, kind: 'comment', settled: true, ...rangeOf(NOTE, 'click per hit') }]);
      const id = doc.threads().find((t) => t.root.id !== comment)!.root.id;
      doc.settle(id, 'accepted');
      expect(doc.settledMarks().map((mark) => [mark.id, mark.kind, mark.settled])).toEqual([
        [id, 'suggestion', true],
        [comment, 'comment', true],
      ]);
      // The open threads' marks are untouched, and the settled ones are not among them.
      expect(doc.marks().some((mark) => mark.settled === true)).toBe(false);
    });

    it('names the section of each place of a change, and where its places point now', () => {
      const doc = ReviewDoc.read('a.md', null, NOTE);
      const id = doc.suggestChange(NOTE, NOTE.replace('space collects the nut', 'click collects the nut').replace('Soft forest ambience', 'A soft forest ambience'), 'Pia', 'Click is the word.').places;
      expect(id).toBeGreaterThan(0);
      const change = doc.threads().find((t) => t.root.type === 'suggestion')!.root.id;
      expect([doc.sectionOfPlace(change, 0, NOTE), doc.sectionOfPlace(change, 1, NOTE)]).toEqual(['Nutty-Express', 'Sound']);
      expect(doc.sectionOf(change, NOTE)).toBe('Nutty-Express');
      expect(doc.placesOf(change).map((place) => place.from)).toEqual(doc.marks().filter((mark) => mark.id === change).map((mark) => mark.from));
      expect(doc.placesOf('missing')).toEqual([]);
      expect(doc.sectionOfPlace('missing', 0, NOTE)).toBe('');
    });
  });
});

describe('ReviewDoc — a change is accepted whole or not at all (D-280)', () => {
  const SENTENCE = 'Titel-Drift: exakter Titel oder Muster? Und was gilt, wenn ein Fenster seinen Titel ändert, während es zu Besuch ist (Browser-Tab, geöffnete Datei)?';
  const BASE = `# Fenster-Gefängnis\n\n## Offene Fragen\n\n${SENTENCE}\n\n## Ablauf\n\nDer Einschluss dauert zwei Tage.\n`;
  const REWRITE = 'Titel-Drift: exakter Titel so (exakt oder Muster) oder per Prozess. Offen: was, wenn ein Häftling auf Freigang beides ändert (Browser-Tab, geöffnete Datei) — findet der Einschluss ihn wieder?';
  const PROPOSED = BASE.replace(SENTENCE, REWRITE).replace('zwei Tage', 'drei Tage');
  const withEdits = (text: string, edits: readonly { from: number; to: number; insert: string }[]): string =>
    [...edits].sort((a, b) => b.from - a.from).reduce((acc, edit) => acc.slice(0, edit.from) + edit.insert + acc.slice(edit.to), text);
  const change = (doc: ReviewDoc): string => doc.threads().find((t) => t.root.type === 'suggestion')!.root.id;

  it('the rewritten sentence is one place, and accepting with every place found gives exactly the proposed text', () => {
    const doc = ReviewDoc.read('f.md', null, BASE);
    expect(doc.suggestChange(BASE, PROPOSED, 'Pia', 'Die Frage ist offen.').places).toBe(2);
    expect(withEdits(BASE, doc.changesFor(change(doc), BASE)!)).toBe(PROPOSED);
  });

  it('one place whose text changed under it: nothing is applied, the change stays open and shows as detached', () => {
    const doc = ReviewDoc.read('f.md', null, BASE);
    doc.suggestChange(BASE, PROPOSED, 'Pia', 'Die Frage ist offen.');
    const id = change(doc);
    // The owner edits inside the sentence in the tab; the marks follow, the text under the place is no longer the one proposed against.
    const edited = BASE.replace('ein Fenster', 'ein Programmfenster');
    const grown = 'Programm'.length;
    const at = BASE.indexOf('ein Fenster');
    doc.applyMapped(doc.marks().map((m) => (m.from <= at && at < m.to ? { ...m, to: m.to + grown } : m.from > at ? { ...m, from: m.from + grown, to: m.to + grown } : m)));
    expect(doc.changesFor(id, edited)).toBeNull();
    const thread = doc.threads().find((t) => t.root.id === id)!;
    expect(thread.root.resolved).toBe(false);
    expect(thread.places.map((place) => place.status)).toEqual(['detached', 'detached']);
    expect(doc.marks()).toEqual([]);
    // Reject stays possible.
    doc.settle(id, 'rejected');
    expect(doc.comments().find((c) => c.id === id)).toMatchObject({ resolved: true, x_drey_outcome: 'rejected' });
  });

  it('D-283: a superseded or rejected change opens again without its outcome and is placed; an accepted one stays settled', () => {
    const doc = ReviewDoc.read('f.md', null, BASE);
    doc.suggestChange(BASE, PROPOSED, 'Pia', 'Die Frage ist offen.');
    const id = change(doc);
    doc.settle(id, 'superseded');
    doc.reanchorAll(BASE);
    doc.setResolved(id, false, BASE);
    expect(doc.comments().find((c) => c.id === id)).toMatchObject({ resolved: false });
    expect(doc.comments().find((c) => c.id === id)!.x_drey_outcome).toBeUndefined();
    expect(withEdits(BASE, doc.changesFor(id, BASE)!)).toBe(PROPOSED);
    doc.settle(id, 'accepted');
    doc.setResolved(id, false, BASE);
    expect(doc.comments().find((c) => c.id === id)).toMatchObject({ resolved: true, x_drey_outcome: 'accepted' });
  });

  it('D-283: a change whose passage carries an open change stays settled, and the answer names that change', () => {
    const doc = ReviewDoc.read('f.md', null, BASE);
    doc.suggestChange(BASE, PROPOSED, 'Pia', 'Die Frage ist offen.');
    const old = change(doc);
    // Pia asked again on the same passage: her first change was superseded by the second.
    const next = doc.suggestChange(BASE, PROPOSED.replace('drei Tage', 'vier Tage'), 'Pia', 'Genauer.').id!;
    expect(doc.comments().find((c) => c.id === old)).toMatchObject({ resolved: true, x_drey_outcome: 'superseded' });
    expect(doc.setResolved(old, false, BASE)).toMatchObject({ reason: 'own', by: { id: next } });
    expect(doc.comments().find((c) => c.id === old)).toMatchObject({ resolved: true, x_drey_outcome: 'superseded' });
    doc.settle(next, 'rejected');
    expect(doc.setResolved(old, false, BASE)).toBeNull();
    expect(doc.comments().find((c) => c.id === old)).toMatchObject({ resolved: false });
  });

  it('on load, a place found only near its old line or by likeness does not fit: the whole change is detached', () => {
    const seed = ReviewDoc.read('f.md', null, BASE);
    seed.suggestChange(BASE, PROPOSED, 'Pia', 'Die Frage ist offen.');
    const edited = BASE.replace('seinen Titel', 'ihren Titel');
    const doc = ReviewDoc.read('f.md', seed.serialize(), edited);
    const id = change(doc);
    expect(doc.threads().find((t) => t.root.id === id)!.places.map((place) => place.status)).toEqual(['detached', 'detached']);
    expect(doc.changesFor(id, edited)).toBeNull();
  });

  it('an old sidecar with sibling changes of mixed outcomes loads and shows; the open one that no longer fits is detached, the settled one placed as before', () => {
    const accepted = 'Titel-Drift: exakter Titel so (exakt oder Muster) oder per Prozess. Offen: was gilt, wenn ein Fenster seinen Titel ändert, während es zu Besuch ist (Browser-Tab, geöffnete Datei)?';
    const now = BASE.replace(SENTENCE, accepted);
    const sidecar = [
      'mrsf_version: "1.0"',
      'document: f.md',
      'comments:',
      '  - id: s1',
      '    author: Pia',
      "    timestamp: '2026-12-15T09:00:00+01:00'",
      '    text: ""',
      '    type: suggestion',
      '    resolved: true',
      '    x_drey_outcome: accepted',
      '    line: 5',
      '    end_line: 5',
      '    start_column: 39',
      '    end_column: 44',
      "    selected_text: '? Und'",
      "    x_drey_proposed: ') oder per Prozess. Offen:'",
      '  - id: s2',
      '    author: Pia',
      "    timestamp: '2026-12-15T09:00:00+01:00'",
      '    text: ""',
      '    type: suggestion',
      '    resolved: false',
      '    line: 5',
      '    end_line: 5',
      '    start_column: 13',
      '    end_column: 44',
      "    selected_text: 'exakter Titel oder Muster? Und '",
      "    x_drey_proposed: ''",
      '',
    ].join('\n');
    const doc = ReviewDoc.read('f.md', sidecar, now);
    // The open sibling no longer fits: detached. The settled one is placed by re-anchoring as before (point 3 of the review).
    expect(doc.threads().find((t) => t.root.id === 's2')!.places.map((p) => p.status)).toEqual(['detached']);
    expect(doc.threads().find((t) => t.root.id === 's1')!.root).toMatchObject({ resolved: true, x_drey_outcome: 'accepted' });
    expect(doc.changesFor('s2', now)).toBeNull();
    expect(doc.marks()).toEqual([]);
  });
});
