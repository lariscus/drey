import { ApplicationRef, Injector, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { I18nService } from '../i18n';
import { EditorService } from '../services/editor.service';
import { LogService } from '../services/log.service';
import { CommentsService } from './comments.service';
import { ReviewBridge } from './review-bridge.fixture';
import { mountReviewLane, needsOwnLine, ReviewLane } from './review-lane';
import { SuggestionsService } from './suggestions.service';

/**
 * req-831 (board A, C, D, G): the cards of a note's comments and changes in the lane —
 * a change with its reason and its places, a comment with its thread, the composer, the actions on the card, the
 * card under the pointer, and where each card stands.
 */
describe('ReviewLane — the cards beside the text (req-831)', () => {
  const KEY = 'v1::concepts/chestnut.md';
  const PATH = 'concepts/chestnut.md';
  const BUFFER = '# Goal\n\nChestnut lends the hazelnut for a limited time.\n\n## Keys\n\nA visit runs on a key.\n';
  const doc = { key: KEY, vaultId: 'v1', path: PATH, kind: 'text', existsOnDisk: true, bufferContent: BUFFER, savedContent: BUFFER };
  const WHY = 'The note says a limited time but never how long.';

  let svc: CommentsService;
  let suggestions: { accept: ReturnType<typeof vi.fn>; reject: ReturnType<typeof vi.fn>; reply: ReturnType<typeof vi.fn> };
  let view: EditorView;
  let host: HTMLElement;
  let fixture: ComponentFixture<ReviewLane>;
  /** The component's host, typed: the fixture's own element is ny. */
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;

  const tick = async (): Promise<void> => {
    TestBed.inject(ApplicationRef).tick();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const cards = (): HTMLElement[] => [...root().querySelectorAll<HTMLElement>('.card')];
  const card = (id: string): HTMLElement => root().querySelector<HTMLElement>(`[data-card="${id}"]`)!;
  /** A comment of the owner's on the passage; returns its id. */
  async function comment(text: string): Promise<string> {
    const from = BUFFER.indexOf('A visit runs');
    svc.draft.set({ key: KEY, from, to: from + 13, text: 'A visit runs' });
    await svc.submitDraft(text);
    await tick();
    return svc.activeId() ?? '';
  }
  /** A change of Pia's with two places; returns its id. */
  async function change(): Promise<string> {
    await svc.load(KEY);
    (await svc.load(KEY))!.suggestChange(
      BUFFER,
      BUFFER.replace('for a limited time', 'for ten minutes').replace('runs on a key', 'runs on a key that times out'),
      'Pia',
      WHY,
    );
    await svc.persist(KEY);
    await tick();
    const thread = svc.loadedFor(KEY)!.threads().find((t) => t.root.type === 'suggestion')!;
    // One nobody talked about is drawn in the text and has no card.
    await svc.reply(thread.root.id, 'Really?', KEY);
    await tick();
    return thread.root.id;
  }
  const at = async (layout: { id: string; top: number }[]): Promise<void> => {
    fixture.componentInstance.layout.set({ items: layout });
    await tick();
  };
  const topOf = (id: string): number => Number.parseFloat(card(id).style.top);

  beforeEach(async () => {
    (window as unknown as { dreyApi: unknown }).dreyApi = { ...new ReviewBridge('Robert').api, openExternal: vi.fn() };
    suggestions = { accept: vi.fn(async () => undefined), reject: vi.fn(async () => undefined), reply: vi.fn(async () => undefined) };
    TestBed.configureTestingModule({
      providers: [
        { provide: EditorService, useValue: { activePath: signal(KEY), openDocs: signal([doc]), docFor: (key: string) => (key === KEY ? doc : null) } },
        { provide: LogService, useValue: { record: vi.fn() } },
        { provide: SuggestionsService, useValue: suggestions },
        { provide: I18nService, useValue: { t: (key: string) => key, lookup: (key: string) => key } },
      ],
    });
    svc = TestBed.inject(CommentsService);
    // These specs are about the full cards; the rows of the default are `review-lane-rows.spec.ts`.
    svc.expandAll.set(true);
    host = document.createElement('div');
    document.body.appendChild(host);
    view = new EditorView({ state: EditorState.create({ doc: BUFFER }), parent: host });
    fixture = TestBed.createComponent(ReviewLane);
    fixture.componentRef.setInput('view', view);
    fixture.componentRef.setInput('keyOf', () => KEY);
    await svc.load(KEY);
    await tick();
  });

  afterEach(() => {
    fixture.destroy();
    view.destroy();
    host.remove();
    delete (window as unknown as { dreyApi?: unknown }).dreyApi;
  });

  it('draws nothing while the note has no thread', () => {
    expect(cards()).toEqual([]);
  });

  it('a change is one card: its kind, its author, its reason, how many places — and no action visible at rest', async () => {
    const id = await change();
    await at([{ id, top: 100 }]);
    const element = card(id);
    expect(element.classList.contains('change')).toBe(true);
    expect(element.querySelector('.cdh b')?.textContent?.trim()).toBe('comments.change');
    expect(element.querySelector('.cdh .who')?.textContent?.trim()).toBe('Pia');
    expect(element.querySelector('.tx')?.textContent).toContain(WHY);
    expect(element.querySelector('.pls')?.textContent).toContain('comments.places');
    expect(element.querySelector('.acts [title="comments.reply.title"]')).not.toBeNull();
    expect(element.querySelector('.acts [title="comments.accept.title"]')).not.toBeNull();
    // The places open on a click: a row per place, its section and its wording.
    (element.querySelector('.pls') as HTMLElement).click();
    await tick();
    const rows = [...element.querySelectorAll('.plo')].map((row) => row.textContent?.replace(/\s+/g, ' ').trim());
    // The places are the runs of changed words: what differs, not the sentence.
    expect(rows).toEqual(['Goal a limited time ten minutes', 'Keys that times out']);
    expect(topOf(id)).toBe(100);
  });

  it('a comment is a card with its thread; a reply of Pia’s stands under her name', async () => {
    const id = await comment('Ten minutes, as the prototype does.');
    const review = svc.loadedFor(KEY)!;
    review.reply(id, 'Pia', 'I wrote it into Keys as a change.');
    await svc.persist(KEY);
    await at([{ id, top: 40 }]);
    const element = card(id);
    expect(element.classList.contains('change')).toBe(false);
    expect(element.querySelector('.cdh b')?.textContent?.trim()).toBe('comments.comment');
    expect(element.querySelector('.cdh .who')?.textContent?.trim()).toBe('Robert');
    expect([...element.querySelectorAll('.rp .rh b')].map((who) => who.textContent?.trim())).toEqual(['Pia']);
    expect(element.querySelector('.rp .tx')?.textContent).toContain('I wrote it into Keys');
    expect(element.querySelector('.acts [title="comments.resolve.title"]')).not.toBeNull();
  });

  it('the cards stand at their lines in the order of the text, a pushed one under the one before with a hairline', async () => {
    const first = await comment('First');
    const second = await comment('Second');
    const third = await change();
    await at([
      { id: third, top: 300 },
      { id: first, top: 40 },
      { id: second, top: 41 },
    ]);
    expect(cards().map((element) => element.getAttribute('data-card'))).toEqual([first, second, third]);
    // The DOM lays nothing out here, so a card has no height: the second stands a card gap under the first.
    expect(topOf(first)).toBe(40);
    expect(topOf(second)).toBe(48);
    expect(topOf(third)).toBe(300);
    // No hairline for the first; one for the second, from its line to the card's head.
    const lines = [...root().querySelectorAll<HTMLElement>('.con')];
    expect(lines).toHaveLength(1);
    expect(Number.parseFloat(lines[0]!.style.top)).toBe(41 + 13);
    expect(Number.parseFloat(lines[0]!.style.height)).toBe(48 + 18 - 41 - 13);
  });

  it('a detached thread stands first, marked Detached', async () => {
    const gone = await comment('Gone');
    const kept = await comment('Kept');
    await at([{ id: kept, top: 200 }]);
    expect(cards().map((element) => element.getAttribute('data-card'))).toEqual([gone, kept]);
    expect(topOf(gone)).toBe(0);
    expect(card(gone).querySelector('.tag')?.textContent?.trim()).toBe('comments.detached');
    expect(card(kept).querySelector('.tag')).toBeNull();
  });

  it('the pointer on a card makes it the hovered one, a click the active one, and the settled ones come with Show resolved', async () => {
    const id = await comment('Mine');
    // A new comment is the active card; the test starts from none.
    svc.activate(null);
    await at([{ id, top: 10 }]);
    const element = card(id);
    expect(element.classList.contains('act')).toBe(false);
    element.dispatchEvent(new Event('pointerenter'));
    await tick();
    expect(svc.hovered()).toEqual({ key: KEY, id });
    expect(element.classList.contains('act')).toBe(true);
    element.dispatchEvent(new Event('pointerleave'));
    await tick();
    expect(svc.hovered()).toBeNull();
    expect(element.classList.contains('act')).toBe(false);
    element.click();
    await tick();
    expect(svc.activeId()).toBe(id);
    expect(element.classList.contains('act')).toBe(true);
    await svc.setResolved(id, true);
    await tick();
    expect(cards()).toEqual([]);
    svc.showResolved.set(true);
    await tick();
    expect(card(id).classList.contains('done')).toBe(true);
    expect(card(id).querySelector('.out')?.textContent?.trim()).toBe('comments.resolved');
    expect([...card(id).querySelectorAll('.acts .btn')].map((button) => button.textContent?.trim())).toEqual(['comments.reopen']);
  });

  it('Accept and Reject on a change settle it through the suggestions, for this note', async () => {
    const id = await change();
    await at([{ id, top: 10 }]);
    const buttons = [...card(id).querySelectorAll<HTMLButtonElement>('.acts .icon-btn')];
    // Accept, Reject, Reply — and ⋯, which every card has.
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual(['comments.accept', 'comments.reject', 'comments.reply', 'comments.more']);
    buttons[0]!.click();
    expect(suggestions.accept).toHaveBeenCalledWith([id], KEY);
    buttons[1]!.click();
    expect(suggestions.reject).toHaveBeenCalledWith([id], KEY);
  });

  it('*Reply* opens a field in the card; its Reply writes the reply, calls no one, and closes it (req-849)', async () => {
    const id = await comment('Mine');
    await at([{ id, top: 10 }]);
    ([...card(id).querySelectorAll<HTMLButtonElement>('.acts .icon-btn')].find((button) => button.getAttribute('aria-label') === 'comments.reply'))!.click();
    await tick();
    expect(svc.replyFor()).toBe(id);
    const field = card(id).querySelector<HTMLTextAreaElement>('textarea.field')!;
    expect(field).not.toBeNull();
    field.value = '  Ten minutes?  ';
    ([...card(id).querySelectorAll<HTMLButtonElement>('.row-end .btn')].find((button) => button.textContent?.trim() === 'comments.reply'))!.click();
    await tick();
    expect(suggestions.reply).not.toHaveBeenCalled();
    expect(card(id).querySelector('textarea.field')).toBeNull();
    // A comment's reply goes through the comments of its own note.
    expect(svc.loadedFor(KEY)!.threads().find((t) => t.root.id === id)!.replies.map((r) => r.text)).toEqual(['Ten minutes?']);
  });

  it('req-849: the ⋯ menu closes on a pointer-down outside it, on the focus moving into the reply field, and on Escape', async () => {
    const id = await comment('Mine');
    await at([{ id, top: 10 }]);
    const more = (): HTMLButtonElement =>
      [...card(id).querySelectorAll<HTMLButtonElement>('.acts .icon-btn')].find((button) => button.getAttribute('aria-label') === 'comments.more')!;
    const open = async (): Promise<void> => {
      more().click();
      await tick();
      expect(card(id).querySelector('.ctx-menu')).not.toBeNull();
    };
    await open();
    // A pointer-down inside the menu keeps it.
    card(id).querySelector('.ctx-menu')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await tick();
    expect(card(id).querySelector('.ctx-menu')).not.toBeNull();
    // A pointer-down in the text closes it.
    view.contentDOM.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await tick();
    expect(card(id).querySelector('.ctx-menu')).toBeNull();
    // The focus moving into the card's reply field closes it.
    await open();
    svc.requestReply(id, KEY);
    await tick();
    card(id).querySelector<HTMLTextAreaElement>('textarea.field')!.focus();
    await tick();
    expect(card(id).querySelector('.ctx-menu')).toBeNull();
    // Escape closes it.
    await open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick();
    expect(card(id).querySelector('.ctx-menu')).toBeNull();
  });

  it('req-849: a message of his not sent to Pia yet carries the dot; one she answered does not', async () => {
    const id = await comment('Mine');
    await at([{ id, top: 10 }]);
    await vi.waitFor(async () => {
      await tick();
      expect(card(id).querySelector('.cdh .unsent')).not.toBeNull();
    });
    expect(card(id).querySelector('.cdh .unsent')?.getAttribute('title')).toBe('comments.unsent');
    svc.loadedFor(KEY)!.reply(id, 'Pia', 'Answered.');
    await svc.persist(KEY);
    await tick();
    expect(card(id).querySelector('.unsent')).toBeNull();
  });

  it('the composer stands in the lane at the passage: Enter saves, Escape on an empty field drops it', async () => {
    const from = BUFFER.indexOf('A visit runs');
    svc.draft.set({ key: KEY, from, to: from + 13, text: 'A visit runs' });
    await tick();
    await at([{ id: 'draft', top: 60 }]);
    const composer = root().querySelector<HTMLElement>('.card.composer')!;
    expect(composer).not.toBeNull();
    expect(Number.parseFloat(composer.style.top)).toBe(60);
    const field = composer.querySelector<HTMLTextAreaElement>('textarea.field')!;
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick();
    expect(svc.draft()).toBeNull();
    svc.draft.set({ key: KEY, from, to: from + 13, text: 'A visit runs' });
    await tick();
    const again = root().querySelector<HTMLTextAreaElement>('.card.composer textarea.field')!;
    again.value = 'Ten minutes.';
    again.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.waitFor(() => expect(svc.draft()).toBeNull());
    expect(svc.loadedFor(KEY)!.threads().map((t) => t.root.text)).toEqual(['Ten minutes.']);
  });

  it('mountReviewLane puts the cards into a lane the surface shows, and takes them away again', async () => {
    const id = await comment('Mine');
    fixture.destroy();
    const lane = document.createElement('div');
    host.append(lane);
    const mounted = mountReviewLane(TestBed.inject(Injector), lane, view, () => KEY);
    TestBed.inject(ApplicationRef).tick();
    expect(lane.querySelector('app-review-lane')).not.toBeNull();
    mounted.setLayout({ items: [{ id, top: 12 }] });
    TestBed.inject(ApplicationRef).tick();
    expect(lane.querySelector(`[data-card="${id}"]`)).not.toBeNull();
    mounted.dispose();
    expect(lane.querySelector('app-review-lane')).toBeNull();
  });
});

describe('needsOwnLine — an author too long for the head (req-831)', () => {
  it('decides from the parts at their natural width, so the author on its own line does not flip it back', () => {
    // kind icon 16, "Change" 52, the actions 72, gap 8, a head of 240.
    expect(needsOwnLine(60, [16, 52, 72], 8, 240)).toBe(false);
    expect(needsOwnLine(120, [16, 52, 72], 8, 240)).toBe(true);
    // The same author measured while it stands on a line of its own: still too long.
    expect(needsOwnLine(120, [16, 52, 72], 8, 240)).toBe(true);
  });
  it('a part that takes no room adds no gap', () => {
    expect(needsOwnLine(100, [16, 0, 52], 8, 184)).toBe(false);
    expect(needsOwnLine(100, [16, 0, 52], 8, 182)).toBe(true);
  });
});
