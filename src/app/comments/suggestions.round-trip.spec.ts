import { TestBed } from '@angular/core/testing';
import { EditorState, type ChangeSpec } from '@codemirror/state';
import { EditorService } from '../services/editor.service';
import { CommentsService } from './comments.service';
import { ReviewDoc } from './review-doc';
import { SuggestionsService } from './suggestions.service';

/**
 * D-280: every place of a change applied by the real paths — a change written by the store,
 * read back by `ReviewDoc`, accepted by `SuggestionsService.acceptOpen` into the tab's buffer, and through a
 * surface's dispatch — gives exactly the proposed text.
 */
const TABLE: readonly (readonly [string, string, string])[] = [
  ['an insertion after a changed list item', '- a b c\n- d e\n', '- a X c\n- new\n- d e\n'],
  ['an insertion after a changed line of prose', 'Alpha beta gamma.\nDelta.\n', 'Alpha BETA gamma.\nNew.\nDelta.\n'],
  ['unrelated sentences with insertions', 'A cat sat. A dog ran.\n\nThe end is near.\n', 'A black cat sat. A dog ran fast.\n\nThe end is here. Truly.\n'],
  ['the deletion of a whole line', 'Keep.\nDrop this line.\nKeep too.\n', 'Keep.\nKeep too.\n'],
  ['a change at the end without a final newline', 'First line.\nLast words here', 'First line.\nLast changed words there'],
  ['a hard-wrapped list item', '- item one is\n  wrapped here and red.\n', '- item two is\n  wrapped here and blue.\n'],
  ['a list inside a quote', '> - one red\n> - two red\n', '> - one blue\n> - two green\n'],
];

describe('SuggestionsService.acceptOpen — round trip through the real store and ReviewDoc', () => {
  let buffer: string;
  let review: ReviewDoc;
  let view: { state: EditorState; dispatch(spec: { changes: ChangeSpec }): void } | undefined;
  let svc: SuggestionsService;

  /** `calls`: one model call each, in order — its author and the text it proposes for `base`. */
  function setUp(base: string, after: string | readonly (readonly [string, string])[], surface: boolean): void {
    buffer = base;
    const seed = ReviewDoc.read('n.md', null, base);
    for (const [author, text] of typeof after === 'string' ? [['Pia', after] as const] : after) {
      seed.suggestChange(base, text, author, 'Why.');
    }
    review = ReviewDoc.read('n.md', seed.serialize(), base);
    view = surface
      ? {
          state: EditorState.create({ doc: base }),
          dispatch(spec) {
            this.state = this.state.update(spec).state;
          },
        }
      : undefined;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: EditorService, useValue: { docFor: () => ({ bufferContent: buffer }), updateBuffer: (_key: string, text: string) => (buffer = text) } },
        { provide: CommentsService, useValue: { loadedFor: () => review, latest: async () => review, viewOf: () => view, persist: async () => undefined, refresh: () => undefined } },
      ],
    });
    svc = TestBed.inject(SuggestionsService);
  }

  it.each(TABLE)('into the buffer: %s', async (_name, base, after) => {
    setUp(base, after, false);
    expect(await svc.acceptOpen('v1', 'n.md')).toEqual({ accepted: 1, comments: 0 });
    expect(buffer).toBe(after);
  });

  it.each(TABLE)('through a surface: %s', async (_name, base, after) => {
    setUp(base, after, true);
    expect(await svc.acceptOpen('v1', 'n.md')).toEqual({ accepted: 1, comments: 0 });
    expect(view!.state.doc.toString()).toBe(after);
  });

  const BASE = 'First sentence here.\n\nSecond sentence there.\n';

  it.each([false, true])('Accept all over two changes in one note (surface: %s)', async (surface) => {
    const first = BASE.replace('First sentence', 'Opening sentence');
    const second = BASE.replace('there.', 'over there.');
    setUp(BASE, [['Pia', first], ['UX review', second]], surface);
    expect(review.threads().filter((t) => !t.root.resolved)).toHaveLength(2);
    expect(await svc.acceptOpen('v1', 'n.md')).toEqual({ accepted: 2, comments: 0 });
    const result = surface ? view!.state.doc.toString() : buffer;
    expect(result).toBe('Opening sentence here.\n\nSecond sentence over there.\n');
  });

  it.each([false, true])('D-286 A: her later call over one place of her two-place change supersedes it whole; Accept all applies only the later one (surface: %s)', async (surface) => {
    const earlier = BASE.replace('First', 'Initial').replace('there.', 'over there.');
    setUp(BASE, [['Pia', earlier], ['Pia', BASE.replace('First', 'Opening')]], surface);
    expect(review.threads().map((t) => [t.root.author, t.root.resolved, t.root.x_drey_outcome ?? null])).toEqual([
      ['Pia', true, 'superseded'],
      ['Pia', false, null],
    ]);
    expect(await svc.acceptOpen('v1', 'n.md')).toEqual({ accepted: 1, comments: 0 });
    // "over there" went with the superseded change: it is not proposed any more.
    expect(surface ? view!.state.doc.toString() : buffer).toBe(BASE.replace('First', 'Opening'));
  });

  it.each([false, true])('D-286 A: her call over two earlier changes of hers supersedes both; Accept all gives exactly its text (surface: %s)', async (surface) => {
    const third = BASE.replace('First', 'Opening').replace('there.', 'yonder.');
    setUp(BASE, [['Pia', BASE.replace('First', 'Initial')], ['Pia', BASE.replace('there.', 'over there.')], ['Pia', third]], surface);
    // Threads come in the order of the text: count the outcomes, not their order.
    const outcomes = review.threads().map((t) => `${t.root.resolved} ${t.root.x_drey_outcome ?? 'open'}`).sort();
    expect(outcomes).toEqual(['false open', 'true superseded', 'true superseded']);
    expect(await svc.acceptOpen('v1', 'n.md')).toEqual({ accepted: 1, comments: 0 });
    expect(surface ? view!.state.doc.toString() : buffer).toBe(third);
  });

  it.each([false, true])('D-286 B: a call over another author’s open change is refused; Accept all applies the reviewer’s (surface: %s)', async (surface) => {
    setUp(BASE, [['UX review', BASE.replace('First', 'Initial')], ['Pia', BASE.replace('First', 'Opening')]], surface);
    expect(review.threads().map((t) => [t.root.author, t.root.resolved])).toEqual([['UX review', false]]);
    expect(await svc.acceptOpen('v1', 'n.md')).toEqual({ accepted: 1, comments: 0 });
    expect(surface ? view!.state.doc.toString() : buffer).toBe(BASE.replace('First', 'Initial'));
  });
});
