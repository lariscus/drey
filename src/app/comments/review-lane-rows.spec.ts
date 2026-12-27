import { ApplicationRef, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { I18nService } from '../i18n';
import { EditorService } from '../services/editor.service';
import { LogService } from '../services/log.service';
import { CommentsService } from './comments.service';
import { ReviewBridge } from './review-bridge.fixture';
import { ReviewLane } from './review-lane';
import { SuggestionsService } from './suggestions.service';

/**
 * Owner's draft A (2026-12-15): in the lane every thread is a row of one line and only the active one is a full card,
 * at its line; *Expand all cards* brings the cards back; a composer and a card with a reply field stay open.
 */
describe('ReviewLane — one open card, the others rows (owner request 2026-12-15)', () => {
  const KEY = 'v1::concepts/chestnut.md';
  const BUFFER = '# Goal\n\nChestnut lends the hazelnut for a limited time.\n\n## Keys\n\nA visit runs on a key.\n';
  const doc = { key: KEY, vaultId: 'v1', path: 'concepts/chestnut.md', kind: 'text', existsOnDisk: true, bufferContent: BUFFER, savedContent: BUFFER };

  let svc: CommentsService;
  let view: EditorView;
  let host: HTMLElement;
  let fixture: ComponentFixture<ReviewLane>;
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const tick = async (): Promise<void> => {
    TestBed.inject(ApplicationRef).tick();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const card = (id: string): HTMLElement => root().querySelector<HTMLElement>(`[data-card="${id}"]`)!;
  const isRow = (id: string): boolean => card(id).classList.contains('fold');
  const topOf = (id: string): number => Number.parseFloat(card(id).style.top);
  const at = async (layout: { id: string; top: number }[]): Promise<void> => {
    fixture.componentInstance.layout.set({ items: layout });
    await tick();
  };
  /** A comment of the owner's; it is the active card when written, so the test lets go of it. */
  async function comment(text: string): Promise<string> {
    const from = BUFFER.indexOf('A visit runs');
    svc.draft.set({ key: KEY, from, to: from + 13, text: 'A visit runs' });
    await svc.submitDraft(text);
    const id = svc.activeId() ?? '';
    svc.activate(null);
    await tick();
    return id;
  }
  async function change(): Promise<string> {
    (await svc.load(KEY))!.suggestChange(BUFFER, BUFFER.replace('for a limited time', 'for ten minutes'), 'Pia', 'No duration.');
    await svc.persist(KEY);
    await tick();
    const { id } = svc.loadedFor(KEY)!.threads().find((t) => t.root.type === 'suggestion')!.root;
    // One nobody talked about is drawn in the text and has no card.
    await svc.reply(id, 'Really?', KEY);
    await tick();
    return id;
  }

  beforeEach(async () => {
    (window as unknown as { dreyApi: unknown }).dreyApi = { ...new ReviewBridge('Robert').api, openExternal: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        { provide: EditorService, useValue: { activePath: signal(KEY), openDocs: signal([doc]), docFor: (key: string) => (key === KEY ? doc : null) } },
        { provide: LogService, useValue: { record: vi.fn() } },
        { provide: SuggestionsService, useValue: { accept: vi.fn(), reject: vi.fn(), reply: vi.fn() } },
        { provide: I18nService, useValue: { t: (key: string) => key, lookup: (key: string) => key } },
      ],
    });
    svc = TestBed.inject(CommentsService);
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

  it('every thread is a row by default: its kind, its author and the beginning of its text, no body, no actions', async () => {
    const first = await comment('Ten minutes, as the prototype does.');
    await at([{ id: first, top: 40 }]);
    const row = card(first);
    expect(isRow(first)).toBe(true);
    expect(row.querySelector('.cdh b')?.textContent?.trim()).toBe('comments.comment');
    expect(row.querySelector('.cdh .who')?.textContent?.trim()).toBe('Robert');
    expect(row.querySelector('.tease')?.textContent).toContain('Ten minutes');
    expect(row.querySelector('.tx')).toBeNull();
    expect(row.querySelector('.acts')).toBeNull();
    expect(row.getAttribute('role')).toBe('button');
    expect(row.getAttribute('tabindex')).toBe('0');
  });

  it('a change’s row shows what it changes — the old words struck, the new beside them — not its reason', async () => {
    const id = await change();
    await at([{ id, top: 40 }]);
    const tease = card(id).querySelector('.tease')!;
    expect(tease.querySelector('.del')?.textContent).toBe('a limited time');
    expect(tease.querySelector('.ins')?.textContent).toBe('ten minutes');
    expect(tease.textContent).not.toContain('No duration');
  });

  it('a click on a row opens it, exactly one card is open, and the one before folds', async () => {
    const a = await comment('First');
    const b = await comment('Second');
    await at([
      { id: a, top: 40 },
      { id: b, top: 200 },
    ]);
    card(a).click();
    await tick();
    expect([isRow(a), isRow(b)]).toEqual([false, true]);
    card(b).click();
    await tick();
    expect(svc.activeId()).toBe(b);
    expect([isRow(a), isRow(b)]).toEqual([true, false]);
  });

  it('a click on the open card’s head, left of its actions, folds it; so does the chevron', async () => {
    const id = await comment('Mine');
    await at([{ id, top: 40 }]);
    card(id).click();
    await tick();
    expect(isRow(id)).toBe(false);
    card(id).querySelector<HTMLElement>('.cdh')!.click();
    await tick();
    expect(svc.activeId()).toBeNull();
    expect(isRow(id)).toBe(true);
    card(id).click();
    await tick();
    card(id).querySelector<HTMLElement>('.acts [aria-label="comments.fold"]')!.click();
    await tick();
    expect(svc.activeId()).toBeNull();
    expect(isRow(id)).toBe(true);
  });

  it('a click on an action of the open card does not fold it', async () => {
    const id = await comment('Mine');
    await at([{ id, top: 40 }]);
    card(id).click();
    await tick();
    card(id).querySelector<HTMLElement>('.acts [aria-label="comments.resolve"]')!.click();
    await tick();
    expect(svc.loadedFor(KEY)!.threads()[0]!.root.resolved).toBe(true);
  });

  it('the thread made active elsewhere — the passage, the margin’s bar — is the open card', async () => {
    const a = await comment('First');
    const b = await comment('Second');
    await at([
      { id: a, top: 40 },
      { id: b, top: 200 },
    ]);
    svc.activate(b);
    await tick();
    expect([isRow(a), isRow(b)]).toEqual([true, false]);
    svc.activate(null);
    await tick();
    expect([isRow(a), isRow(b)]).toEqual([true, true]);
  });

  it('Enter and Space on a focused row open it; focusing it opens nothing', async () => {
    const a = await comment('First');
    const b = await comment('Second');
    await at([
      { id: a, top: 40 },
      { id: b, top: 200 },
    ]);
    card(a).dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await tick();
    expect(svc.activeId()).toBeNull();
    card(a).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await tick();
    expect(svc.activeId()).toBe(a);
    card(b).dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    await tick();
    expect(svc.activeId()).toBe(b);
  });

  it('the rows stand at their lines; the open card stands at its own, the rows above give way up, the rows below down', async () => {
    const a = await comment('A');
    const b = await comment('B');
    const c = await comment('C');
    await at([
      { id: a, top: 100 },
      { id: b, top: 110 },
      { id: c, top: 400 },
    ]);
    // No active thread: a plain push-down by the row's height.
    expect([topOf(a), topOf(b), topOf(c)]).toEqual([100, 124, 400]);
    svc.activate(b);
    await tick();
    expect(topOf(b)).toBe(110);
    // Above: lifted to end a card gap above the open card; the row far below keeps its line.
    expect(topOf(a)).toBe(110 - 8 - 24);
    expect(topOf(c)).toBe(400);
    // A hairline leads to the lifted row only.
    expect(root().querySelectorAll('.con')).toHaveLength(1);
  });

  it('Expand all cards: every thread is a full card again, nothing folds, the cards push down as before', async () => {
    const a = await comment('A');
    const b = await comment('B');
    await at([
      { id: a, top: 40 },
      { id: b, top: 41 },
    ]);
    svc.expandAll.set(true);
    await tick();
    expect([isRow(a), isRow(b)]).toEqual([false, false]);
    expect(topOf(a)).toBe(40);
    expect(topOf(b)).toBe(48);
    expect(card(a).querySelector('.tx')).not.toBeNull();
    expect(card(a).querySelector('.acts [aria-label="comments.fold"]')).toBeNull();
    svc.expandAll.set(false);
    await tick();
    expect([isRow(a), isRow(b)]).toEqual([true, true]);
  });

  it('the composer is open while it is written, whatever is active; the other threads stay rows', async () => {
    const a = await comment('A');
    const from = BUFFER.indexOf('A visit runs');
    svc.draft.set({ key: KEY, from, to: from + 13, text: 'A visit runs' });
    await at([
      { id: a, top: 40 },
      { id: 'draft', top: 200 },
    ]);
    expect(isRow(a)).toBe(true);
    const composer = root().querySelector<HTMLElement>('.card.composer')!;
    expect(composer.classList.contains('fold')).toBe(false);
    expect(Number.parseFloat(composer.style.top)).toBe(200);
    svc.activate(null);
    await tick();
    expect(root().querySelector('.card.composer textarea.field')).not.toBeNull();
  });

  it('a card with its reply field open does not fold when nothing is active any more', async () => {
    const a = await comment('A');
    await at([{ id: a, top: 40 }]);
    svc.requestReply(a, KEY);
    await tick();
    expect(isRow(a)).toBe(false);
    svc.activate(null);
    await tick();
    expect(isRow(a)).toBe(false);
    svc.closeReply(a);
    await tick();
    expect(isRow(a)).toBe(true);
  });

  it('a card with its ⋯ menu open does not fold when nothing is active any more, and folds once the menu is closed', async () => {
    const a = await comment('A');
    await at([{ id: a, top: 40 }]);
    card(a).click();
    await tick();
    card(a).querySelector<HTMLElement>('.acts [aria-label="comments.more"]')!.click();
    await tick();
    expect(svc.menuFor()).toBe(a);
    svc.activate(null);
    await tick();
    expect(isRow(a)).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick();
    expect(svc.menuFor()).toBeNull();
    expect(isRow(a)).toBe(true);
  });

  it('a detached thread, shown first, is a row like the others', async () => {
    const gone = await comment('Gone');
    const kept = await comment('Kept');
    await at([{ id: kept, top: 200 }]);
    expect(card(gone).classList.contains('fold')).toBe(true);
    expect(card(gone).querySelector('.tag')?.textContent?.trim()).toBe('comments.detached');
    expect(topOf(gone)).toBe(0);
    expect(root().querySelectorAll('.con')).toHaveLength(0);
  });

  it('the row under the pointer keeps its place when the lines move under it, and a row opened by the pointer stands at its line', async () => {
    const a = await comment('A');
    const b = await comment('B');
    await at([
      { id: a, top: 100 },
      { id: b, top: 110 },
    ]);
    card(b).dispatchEvent(new Event('pointerenter'));
    await tick();
    expect(topOf(b)).toBe(124);
    // The text is marked anew under the pointer and its lines move: the row stays under it.
    await at([
      { id: a, top: 130 },
      { id: b, top: 140 },
    ]);
    expect(topOf(b)).toBe(124);
    // Opened by a click, the card stands at its line, not where the row stood.
    card(b).click();
    await tick();
    expect(topOf(b)).toBe(140);
  });
});
