import { ApplicationRef, Injector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { I18nService } from '../i18n';
import { EditorService } from '../services/editor.service';
import { LogService } from '../services/log.service';
import { CommentsService } from './comments.service';
import { ReviewBridge } from './review-bridge.fixture';
import { mountReviewInlineCard } from './review-inline-cards';
import { SuggestionsService } from './suggestions.service';

/**
 * req-832 (the concept of req-776 D1, board H): where the worked column has no room for the lane, the cards stand in
 * the text — one under each passage, the open one whole and the others rows; a click on a row opens it and closes
 * the one that was open; the top of the note holds the cards that lost their passage.
 */
describe('mountReviewInlineCard — the cards in the text (req-832)', () => {
  const KEY = 'v1::concepts/chestnut.md';
  const BUFFER = '# Goal\n\nChestnut lends the hazelnut for a limited time.\n\n## Keys\n\nA visit runs on a key.\n';
  const doc = { key: KEY, vaultId: 'v1', path: 'concepts/chestnut.md', kind: 'text', existsOnDisk: true, bufferContent: BUFFER, savedContent: BUFFER };

  let svc: CommentsService;
  let view: EditorView;
  let host: HTMLElement;
  const disposers: (() => void)[] = [];
  const tick = (): void => TestBed.inject(ApplicationRef).tick();

  async function comment(text: string, anchor: string): Promise<string> {
    const from = BUFFER.indexOf(anchor);
    svc.draft.set({ key: KEY, from, to: from + anchor.length, text: anchor });
    await svc.submitDraft(text);
    return svc.activeId() ?? '';
  }

  function mount(id: string | null): HTMLElement {
    const dom = document.createElement('div');
    host.append(dom);
    disposers.push(mountReviewInlineCard(TestBed.inject(Injector), dom, id, view, () => KEY));
    tick();
    return dom;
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
    await svc.load(KEY);
  });

  afterEach(() => {
    disposers.splice(0).forEach((dispose) => dispose());
    view.destroy();
    host.remove();
    delete (window as unknown as { dreyApi?: unknown }).dreyApi;
  });

  it('the active card is open, another one is a row — who, and the first words; a click on the row opens it', async () => {
    const first = await comment('Ten minutes, say.', 'limited time');
    const second = await comment('After a crash a key may lie on both sides.', 'A visit');
    const a = mount(first);
    const b = mount(second);
    // The second one was written last: it is the active one.
    expect(b.querySelector('app-review-card')!.classList.contains('fold')).toBe(false);
    expect(b.querySelector('.tx')?.textContent).toContain('After a crash');
    const row = a.querySelector<HTMLElement>('app-review-card')!;
    expect(row.classList.contains('fold')).toBe(true);
    expect(row.querySelector('.tease')?.textContent).toBe('Ten minutes, say.');
    expect(row.querySelector('.acts')).toBeNull();
    row.click();
    tick();
    expect(svc.activeId()).toBe(first);
    expect(a.querySelector('app-review-card')!.classList.contains('fold')).toBe(false);
    expect(b.querySelector('app-review-card')!.classList.contains('fold')).toBe(true);
  });

  it('the pointer on a card in the text marks nothing: the lines under it would move and the card with them', async () => {
    const first = await comment('Ten minutes, say.', 'limited time');
    await comment('After a crash a key may lie on both sides.', 'A visit');
    const row = mount(first).querySelector<HTMLElement>('app-review-card')!;
    row.dispatchEvent(new Event('pointerenter'));
    tick();
    expect(svc.hovered()).toBeNull();
    expect(svc.activeId()).not.toBe(first);
    row.dispatchEvent(new Event('pointerleave'));
    tick();
    expect(svc.hovered()).toBeNull();
  });

  it('the open card folds back to its row by the chevron in its head, and then no card is the active one', async () => {
    const id = await comment('Ten minutes, say.', 'limited time');
    const dom = mount(id);
    const card = (): HTMLElement => dom.querySelector<HTMLElement>('app-review-card')!;
    expect(card().classList.contains('fold')).toBe(false);
    card().querySelector<HTMLButtonElement>('.acts button[aria-label="comments.fold"]')!.click();
    tick();
    expect(svc.activeId()).toBeNull();
    expect(card().classList.contains('fold')).toBe(true);
    expect(card().querySelector('.acts')).toBeNull();
  });

  it('a click on the open card\'s head folds it too; a click on one of its actions does not', async () => {
    const id = await comment('Ten minutes, say.', 'limited time');
    const dom = mount(id);
    const card = (): HTMLElement => dom.querySelector<HTMLElement>('app-review-card')!;
    card().querySelector<HTMLElement>('.acts')!.click();
    tick();
    expect(svc.activeId()).toBe(id);
    card().querySelector<HTMLElement>('.cdh .who')!.click();
    tick();
    expect(svc.activeId()).toBeNull();
    expect(card().classList.contains('fold')).toBe(true);
  });

  it('an open change shows the replies in its thread, his and hers, under its reason (board req-849 C)', async () => {
    (await svc.load(KEY))!.suggestChange(BUFFER, BUFFER.replace('for a limited time', 'for ten minutes'), 'Pia', 'No duration.');
    await svc.persist(KEY);
    const id = svc.loadedFor(KEY)!.threads().find((t) => t.root.type === 'suggestion')!.root.id;
    await svc.reply(id, 'Ten minutes is too short.', KEY);
    svc.loadedFor(KEY)!.reply(id, 'Pia', 'Thirty, then.');
    svc.activate(id);
    const dom = mount(id);
    const text = dom.querySelector('app-review-card')!.textContent ?? '';
    expect(text).toContain('No duration.');
    expect(text).toContain('Ten minutes is too short.');
    expect(text).toContain('Thirty, then.');
  });

  it('the composer stands open at its passage', () => {
    const from = BUFFER.indexOf('A visit');
    svc.draft.set({ key: KEY, from, to: from + 7, text: 'A visit' });
    const dom = mount('draft');
    expect(dom.querySelector('app-review-card.composer textarea.field')).not.toBeNull();
  });

  it('the top holds nothing while every thread has its passage', async () => {
    await comment('Mine', 'A visit');
    const top = mount(null);
    expect(top.querySelector('app-review-inline-cards')!.classList.contains('empty')).toBe(true);
  });
});
