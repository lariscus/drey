import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { withEdits } from '../../../../shared/change-blocks';
import type { AcceptOutcome, AcceptRequest } from '../../../../shared/ipc/change-steps';
import { EditorPrefsService } from '../../editor/editor-prefs.service';
import { EditorService } from '../../services/editor.service';
import { ToastService } from '../../states';
import { CommentsService } from '../comments.service';
import { ReviewDoc } from '../review-doc';
import { ProposalsService } from './proposals.service';

/** Accept writes through main and settles afterwards; Reject touches the comment file alone. */
const KEY = 'v::n.md';
const NOTE = 'Eins ist da.\n\nZwei ist hier.\n';
const AFTER = 'Eins ist dort.\n\nZwei ist weg.\n';

describe('ProposalsService', () => {
  const docs = signal<readonly { key: string; bufferContent: string; path: string; vaultId: string }[]>([]);
  const revision = signal(0);
  const markup = signal('simple');
  const written: AcceptRequest[] = [];
  const said: string[] = [];
  let outcome: AcceptOutcome | null;
  let review: ReviewDoc;
  let persisted: number;
  let service: ProposalsService;

  beforeEach(() => {
    vi.useFakeTimers();
    outcome = null;
    persisted = 0;
    written.length = said.length = 0;
    markup.set('simple');
    docs.set([{ key: KEY, bufferContent: NOTE, path: 'n.md', vaultId: 'v' }]);
    review = ReviewDoc.read('n.md', null, NOTE);
    review.suggestChange(NOTE, AFTER, 'Assistant', 'Weil.');
    vi.stubGlobal('dreyApi', {
      acceptProposed: async (request: AcceptRequest) => {
        written.push(request);
        if (outcome === null) {
          type(withEdits(request.before, request.edits));
        }
        return outcome ?? { kind: 'done', unsaved: false };
      },
    });
    const comments = {
      revision,
      loadedFor: (key: string) => (key === KEY ? review : null),
      latest: async () => review,
      persist: async () => void persisted++,
      refresh: () => revision.update((n) => n + 1),
      closeReply: () => undefined,
      setResolved: async (id: string) => void review.setResolved(id, true),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: CommentsService, useValue: comments },
        { provide: EditorService, useValue: { openDocs: docs, docFor: (key: string) => docs().find((doc) => doc.key === key) ?? null } },
        { provide: EditorPrefsService, useValue: { reviewMarkup: markup } },
        { provide: ToastService, useValue: { show: ({ text }: { text: string }) => said.push(text) } },
      ],
    });
    service = TestBed.inject(ProposalsService);
    TestBed.tick();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const type = (text: string): void => docs.update(([doc]) => [{ ...doc!, bufferContent: text }]);
  const text = (): string => docs()[0]!.bufferContent;
  const ids = (): string[] => service.of(KEY)?.units.map(({ id }) => id) ?? [];
  const outcomes = (): (string | undefined)[] => review.comments().map((one) => (one.resolved ? one.x_drey_outcome : 'open')).sort();

  it('accepts one place, writes only it, and keeps the other waiting', async () => {
    await service.accept(KEY, [ids()[0]!]);
    expect(text()).toBe('Eins ist dort.\n\nZwei ist hier.\n');
    expect(written.map(({ vaultId, path, before }) => [vaultId, path, before])).toEqual([['v', 'n.md', NOTE]]);
    expect(outcomes()).toEqual(['accepted', 'open']);
    expect(ids()).toHaveLength(1);
  });

  it('accepts all of them in one write', async () => {
    await service.accept(KEY, ids());
    expect([text(), written.length, outcomes()]).toEqual([AFTER, 1, ['accepted']]);
    expect(service.of(KEY)).toBeNull();
  });

  it('settles nothing when main did not write', async () => {
    outcome = { kind: 'changed' };
    await service.accept(KEY, ids());
    expect([text(), outcomes(), persisted, said.length]).toEqual([NOTE, ['open'], 0, 1]);
  });

  it('rejects one place without touching the note', async () => {
    await service.reject(KEY, [ids()[1]!]);
    expect([text(), written.length, outcomes()]).toEqual([NOTE, 0, ['open', 'rejected']]);
  });

  it('refuses a place he has written into, and offers it again when his text is taken back', () => {
    type(NOTE.replace('Eins ist da', 'Ganz anders'));
    TestBed.tick();
    vi.advanceTimersByTime(300);
    expect(service.shownNotes().get(KEY)!.proposals.map(({ takes, notice }) => [takes, notice !== null]).sort()).toEqual([[false, true], [true, false]]);
    type(NOTE);
    TestBed.tick();
    vi.advanceTimersByTime(300);
    expect(service.shownNotes().get(KEY)!.proposals.map(({ takes }) => takes)).toEqual([true, true]);
  });

  it('puts nothing in a second time when the note has it already', async () => {
    type('Eins ist dort.\n\nZwei ist hier.\n');
    TestBed.tick();
    vi.advanceTimersByTime(300);
    const [standing] = service.of(KEY)!.units.filter(({ state }) => state === 'stands');
    await service.accept(KEY, [standing!.id]);
    expect([text(), written.length, outcomes()]).toEqual(['Eins ist dort.\n\nZwei ist hier.\n', 0, ['accepted', 'open']]);
    expect(said).toHaveLength(1);
  });

  it('shows nothing while the comments are hidden', () => {
    markup.set('hidden');
    expect([service.of(KEY), service.shownNotes().size]).toEqual([null, 0]);
  });

  describe('of one word in several places', () => {
    const TREES = 'Die Eichel liegt da.\n\nEine Eichel ist rund.\n\nMeine Eichel gehört mir.\n';
    const third = TREES.replace('Meine Eichel', 'Meine Nuss');

    beforeEach(() => {
      type(TREES);
      review = ReviewDoc.read('n.md', null, TREES);
      review.suggestChange(TREES, TREES.replaceAll('Eichel', 'Nuss'), 'Assistant', 'Weil.');
      look();
    });
    const look = (): void => {
      revision.update((n) => n + 1);
      TestBed.tick();
      vi.advanceTimersByTime(300);
    };
    const settledAt = (): (number | undefined)[] => review.comments().filter((one) => one.resolved).map((one) => one.line);

    it('accepts the one he pressed, and records that one', async () => {
      await service.accept(KEY, [ids()[2]!]);
      expect([text(), settledAt()]).toEqual([third, [5]]);
      await service.accept(KEY, ids());
      expect(text()).toBe(TREES.replaceAll('Eichel', 'Nuss'));
      expect(outcomes()).toEqual(['accepted', 'accepted']);
    });

    it('rejects the one he pressed, and Accept all does not bring it back', async () => {
      await service.reject(KEY, [ids()[2]!]);
      expect(settledAt()).toEqual([5]);
      look();
      await service.accept(KEY, ids());
      expect(text()).toBe(TREES.replaceAll('Eichel', 'Nuss').replace('Meine Nuss', 'Meine Eichel'));
    });

    it('takes a double click for one, and says nothing of it', async () => {
      const [first] = ids();
      await Promise.all([service.accept(KEY, [first!]), service.accept(KEY, [first!])]);
      expect([text(), said]).toEqual([TREES.replace('Eichel', 'Nuss'), []]);
      look();
      const [next] = ids();
      await Promise.all([service.reject(KEY, [next!]), service.reject(KEY, [next!])]);
      expect([settledAt().sort(), said]).toEqual([[1, 3], []]);
    });

    it('takes a second press while the first is written, also when a save recorded the places anew meanwhile', async () => {
      const longer = TREES.replace('Die Eichel', 'Oben.\n\nDie Eichel');
      vi.spyOn(TestBed.inject(CommentsService), 'persist').mockImplementation(async () => void review.syncLineFields(text()));
      type(longer);
      review.reanchorAll(longer);
      look();
      const [first, , last] = ids();
      review.syncLineFields(longer);
      await Promise.all([service.accept(KEY, [first!]), service.accept(KEY, [last!])]);
      expect([text(), said]).toEqual([longer.replace('Die Eichel', 'Die Nuss').replace('Meine Eichel', 'Meine Nuss'), []]);
    });
  });

  it('looks at a note again only when it or the comments changed', () => {
    const looked = vi.spyOn(review, 'partsOf');
    docs.update((open) => [...open, { key: 'v::other.md', bufferContent: '', path: 'other.md', vaultId: 'v' }]);
    TestBed.tick();
    for (const letter of 'abc') {
      docs.update(([one, other]) => [one!, { ...other!, bufferContent: other!.bufferContent + letter }]);
      TestBed.tick();
      vi.advanceTimersByTime(300);
    }
    expect(looked).not.toHaveBeenCalled();
    revision.update((n) => n + 1);
    TestBed.tick();
    expect(looked).toHaveBeenCalledOnce();
  });
});
