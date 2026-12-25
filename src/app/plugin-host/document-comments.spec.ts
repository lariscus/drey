import { ApplicationRef, Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EditorView } from '@codemirror/view';
import { createChangeReport } from '@cards/change-report';
import { reviewMarksField } from '@markdown-surface/review-marks';
import { checkChange, parseChange } from '../../../shared/architecture-change';
import { normalizeAppConfig } from '../../../shared/app-config';
import type { CommentListHandle, CommentListSpec, ListedThread, MarkdownViewHandle } from '../../../shared/plugin-api/renderer';
import { CommentLists, registerCommentsEditor } from '../comments';
import { KeybindingService } from '../keybindings';
import { EditTargetService } from '../services/edit-target.service';
import { ToastService } from '../states';
import { mountMarkdownView } from './markdown-view';
import { EditorContextMenuRegistry } from './menu-contributions.service';
import { withComments } from './report-comments';

const TEXT = '# Goal\n\nThe lead waits ten minutes.\n\nThen it asks.\n';

const thread = (id: string, over: Partial<ListedThread> = {}): ListedThread => ({
  id,
  part: 'goal',
  heading: 'Goal',
  quote: 'waits ten minutes',
  resolved: false,
  messages: [{ id: `${id}-1`, author: 'You', at: '2026-01-02T10:00:00Z', text: `Words of ${id}`, by: 'owner' }],
  ...over,
});

/** ADR-0163: a plugin's list with a note's cards, beside whatever the plugin draws. */
describe('the comments of a document of a plugin', () => {
  let width = 1200;
  let lists: CommentLists;
  let handle: CommentListHandle;
  let page: HTMLElement;
  const views: MarkdownViewHandle[] = [];
  const kept = { onAdd: vi.fn(), onReply: vi.fn(), onResolve: vi.fn(), onRemove: vi.fn(), onDrafts: vi.fn() };

  /** Runs effects and the frames they ask for until nothing moves. */
  const settle = async (): Promise<void> => {
    for (let n = 0; n < 4; n += 1) {
      TestBed.inject(ApplicationRef).tick();
      await new Promise((done) => requestAnimationFrame(done));
      await Promise.resolve();
    }
  };
  const draw = (content = TEXT): MarkdownViewHandle => {
    const view = mountMarkdownView(TestBed.inject(Injector), { mode: 'view', content, comments: { list: handle, part: 'goal', heading: 'Goal' } });
    views.push(view);
    return view;
  };
  const open = async (threads: readonly ListedThread[], over: Partial<CommentListSpec> = {}): Promise<HTMLElement> => {
    handle = lists.create({ threads, ...kept, ...over });
    page = handle.page(draw().element);
    document.body.append(page);
    await settle();
    return page;
  };
  const cm = (): EditorView => EditorView.findFromDOM(page.querySelector('.cm-editor') as HTMLElement)!;
  const marksOf = (): readonly string[] => cm().state.field(reviewMarksField).marks.map(({ id, from, to }) => `${id}:${cm().state.sliceDoc(from, to)}`);
  const card = (id: string): HTMLElement | null => page.querySelector(`app-review-card[data-card="${id}"]`);
  const press = (root: Element, label: string): void => root.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!.click();
  const type = (id: string, words: string): HTMLTextAreaElement => {
    const field = card(id)!.querySelector('textarea')!;
    field.value = words;
    field.dispatchEvent(new Event('input'));
    return field;
  };

  beforeAll(() => {
    const rect = { x: 0, y: 0, top: 0, left: 0, right: 10, bottom: 16, width: 10, height: 16, toJSON: () => ({}) } as DOMRect;
    Range.prototype.getClientRects = () => [rect] as unknown as DOMRectList;
  });

  beforeEach(() => {
    width = 1200;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    (window as unknown as { dreyApi: unknown }).dreyApi = { getConfig: () => Promise.resolve(normalizeAppConfig({})) };
    Object.values(kept).forEach((one) => one.mockReset().mockResolvedValue(true));
    TestBed.runInInjectionContext(() => registerCommentsEditor());
    lists = TestBed.inject(CommentLists);
  });

  afterEach(() => {
    views.splice(0).forEach((view) => view.dispose());
    handle.dispose();
    page.remove();
    vi.restoreAllMocks();
    delete (window as unknown as { dreyApi?: unknown }).dreyApi;
  });

  it('marks the passage, shows the card in full beside it, and says what is not sent', async () => {
    await open([thread('a', { lines: [{ text: 'Passage as before' }] }), thread('b', { quote: '', messages: [{ id: 'b1', author: 'Tool', at: '', text: 'From a program', by: 'program' }] })]);
    expect(page.classList.contains('has-lane')).toBe(true);
    expect(marksOf()).toEqual(['a:waits ten minutes']);
    expect(card('a')!.closest('.comment-page-lane')).not.toBeNull();
    expect(card('a')!.textContent).toContain('Words of a');
    expect(card('a')!.textContent).toContain('Passage as before');
    expect([card('a'), card('b')].map((one) => one!.querySelector('.unsent') !== null)).toEqual([true, false]);
  });

  it('keeps a comment whose passage is gone at its part, as detached, and one without a part at the top', async () => {
    await open([thread('gone', { quote: 'words that never stood in this text' }), thread('elsewhere', { part: 'not-drawn' }), thread('whole', { part: '', quote: '' })]);
    const detached = (id: string): boolean => card(id)!.querySelector('.tag') !== null;
    expect(['gone', 'elsewhere', 'whole'].map(detached)).toEqual([true, true, false]);
    expect(card('gone')!.querySelector<HTMLElement>('.tag')!.title).toBe('The commented text is no longer in the document');
  });

  it('keeps the open card and half typed words when what is commented is drawn anew', async () => {
    await open([thread('a')]);
    press(card('a')!, 'Reply');
    await settle();
    const field = type('a', 'half a sen');
    const before = views.splice(0);
    handle.page(draw(`${TEXT}\nMore.\n`).element);
    before.forEach((view) => view.dispose());
    handle.update([thread('a', { lines: [{ text: 'Passage as before' }] })]);
    await settle();
    expect(card('a')!.querySelector('textarea')).toBe(field);
    expect(field.value).toBe('half a sen');
    expect(marksOf()).toEqual(['a:waits ten minutes']);
    expect(kept.onDrafts).toHaveBeenLastCalledWith({ begun: null, replies: { a: 'half a sen' } });
  });

  it('keeps them too where the cards stand in the text, and across the change between the two', async () => {
    width = 500;
    await open([thread('a')]);
    expect(page.classList.contains('has-lane')).toBe(false);
    card('a')!.click();
    await settle();
    press(card('a')!, 'Reply');
    await settle();
    type('a', 'half a sen');
    const before = views.splice(0);
    handle.page(draw().element);
    before.forEach((view) => view.dispose());
    await settle();
    expect(card('a')!.closest('.cm-review-inline')).not.toBeNull();
    expect(card('a')!.querySelector('textarea')!.value).toBe('half a sen');
    width = 1200;
    window.dispatchEvent(new Event('resize'));
    page.dispatchEvent(new Event('scroll'));
    await settle();
    expect(card('a')!.closest('.comment-page-lane')).not.toBeNull();
    expect(card('a')!.querySelector('textarea')!.value).toBe('half a sen');
  });

  it('begins with the words kept from the last time', async () => {
    await open([thread('a')], { drafts: { begun: { part: 'goal', heading: 'Goal', quote: 'Then it asks.', text: 'Whom?' }, replies: {} } });
    expect(card('draft')!.querySelector('textarea')!.value).toBe('Whom?');
    expect(marksOf()).toContain('draft:Then it asks.');
  });

  it('comments on the selection from the menu and with the shortcut, and hands the plugin the passage', async () => {
    await open([]);
    const rows = (): readonly unknown[] => TestBed.inject(EditorContextMenuRegistry).items({ surface: 'editor', docPath: null, target: cm().contentDOM, lineNumber: null, lineText: null });
    expect(rows()).toHaveLength(0);
    const at = TEXT.indexOf('Then it asks.');
    cm().dispatch({ selection: { anchor: at, head: at + 13 } });
    expect(rows()).toHaveLength(1);
    TestBed.inject(EditTargetService).register(cm());
    TestBed.inject(KeybindingService).all().find(({ id }) => id === 'comments.add')!.run();
    await settle();
    type('draft', 'Whom?');
    kept.onAdd.mockResolvedValue('new');
    card('draft')!.querySelectorAll<HTMLElement>('button')[1]!.click();
    await settle();
    expect(kept.onAdd).toHaveBeenCalledWith({ part: 'goal', heading: 'Goal', quote: 'Then it asks.' }, 'Whom?');
    expect(card('draft')).toBeNull();
  });

  it('keeps the words when the plugin did not keep them', async () => {
    await open([thread('a')]);
    kept.onReply.mockRejectedValue(new Error('no'));
    press(card('a')!, 'Reply');
    await settle();
    type('a', 'an answer');
    [...card('a')!.querySelectorAll<HTMLElement>('.row-end button')][1]!.click();
    await settle();
    expect(card('a')!.querySelector('textarea')!.value).toBe('an answer');
  });

  const TWICE = '# Goal\n\nAsk him twice.\n\nThen ask him again.\n';

  it('keeps apart passages of the same words, from the selection to the mark', async () => {
    handle = lists.create({ threads: [thread('second', { quote: 'him', occurrence: 2 }), thread('gone', { quote: 'him', occurrence: 3 })], ...kept });
    page = handle.page(draw(TWICE).element);
    document.body.append(page);
    await settle();
    const marks = (): readonly number[] => cm().state.field(reviewMarksField).marks.map(({ from }) => from);
    expect(marks()).toEqual([TWICE.lastIndexOf('him')]);
    expect(card('gone')!.querySelector('.tag')).not.toBeNull();
    for (const [at, occurrence] of [[TWICE.indexOf('him'), 1], [TWICE.lastIndexOf('him'), 2]] as const) {
      cm().dispatch({ selection: { anchor: at - 1, head: at + 3 } });
      TestBed.inject(CommentLists).start(cm().contentDOM);
      expect(kept.onDrafts).toHaveBeenLastCalledWith({ begun: { part: 'goal', heading: 'Goal', quote: 'him', occurrence, text: '' }, replies: {} });
      await settle();
      expect(marks()).toContain(at);
    }
  });

  it('keeps what he types while the plugin keeps an answer or a comment', async () => {
    await open([thread('a')], { drafts: { begun: { part: 'goal', heading: 'Goal', quote: 'Then it asks.', text: '' }, replies: {} } });
    const waiting: ((answer: unknown) => void)[] = [];
    const later = (): Promise<unknown> => new Promise((done) => waiting.push(done));
    kept.onReply.mockImplementation(later);
    kept.onAdd.mockImplementation(later);
    press(card('a')!, 'Reply');
    await settle();
    for (const [id, row] of [['a', '.row-end button'], ['draft', 'button']] as const) {
      type(id, 'First.');
      [...card(id)!.querySelectorAll<HTMLElement>(row)][1]!.click();
      type(id, 'First. And more');
      waiting.pop()!(id === 'a' ? true : 'new');
      await settle();
      expect(card(id)!.querySelector('textarea')!.value).toBe('And more');
    }
    expect(kept.onDrafts).toHaveBeenLastCalledWith({ begun: { part: 'goal', heading: 'Goal', quote: 'Then it asks.', text: 'And more' }, replies: { a: 'And more' } });
    // Sent at one passage, begun at another meanwhile: the words went with the first.
    [...card('draft')!.querySelectorAll<HTMLElement>('button')][1]!.click();
    handle.start({ part: 'goal', heading: 'Goal' });
    waiting.pop()!('newer');
    await settle();
    expect(card('draft')!.querySelector('textarea')!.value).toBe('');
  });

  it('says so and goes on when a callback throws at once', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const throws = (): never => { throw new Error('no'); };
    await open([thread('a')], { onReply: throws, onDrafts: throws, mayRemove: throws });
    const told = vi.spyOn(TestBed.inject(ToastService), 'show');
    press(card('a')!, 'Reply');
    await settle();
    type('a', 'an answer');
    for (const times of [1, 2]) {
      [...card('a')!.querySelectorAll<HTMLElement>('.row-end button')][1]!.click();
      await settle();
      expect(told).toHaveBeenCalledTimes(times);
      expect(card('a')!.querySelector('textarea')!.value).toBe('an answer');
    }
  });

  it.each([500, 1200])('draws no card any more once the list is disposed, %i px wide', async (wide) => {
    width = wide;
    await open([thread('a')]);
    handle.dispose();
    expect(page.querySelector('app-review-card')).toBeNull();
    // The page still stands in the plugin's own, and the views leave after the list.
    document.body.append(page);
    handle.page(views[0]!.element);
    views.splice(0).forEach((view) => view.dispose());
    await settle();
    expect(page.querySelector('app-review-card')).toBeNull();
  });

  it.each([500, 1200])('gives the caret back when the page is drawn anew, %i px wide', async (wide) => {
    width = wide;
    await open([thread('a'), thread('gone', { quote: 'words that never stood in this text' })]);
    for (const id of ['a', 'gone']) {
      card(id)!.click();
      await settle();
      press(card(id)!, 'Reply');
      await settle();
      const field = type(id, 'half a sen');
      field.focus();
      field.setSelectionRange(4, 6);
      const before = views.splice(0);
      handle.page(draw().element);
      before.forEach((view) => view.dispose());
      page.remove();
      document.body.append(page);
      expect(document.activeElement).toBe(document.body);
      await settle();
      const now = card(id)!.querySelector('textarea')!;
      expect(document.activeElement).toBe(now);
      expect([now.selectionStart, now.selectionEnd]).toEqual([4, 6]);
    }
    // He went somewhere else himself: the focus is not taken from there.
    document.dispatchEvent(new Event('pointerdown'));
    (document.activeElement as HTMLElement).blur();
    page.dispatchEvent(new Event('scroll'));
    await settle();
    expect(document.activeElement).toBe(document.body);
  });

  it('marks a report, and a press at a part comments on its words', async () => {
    const words = ['### Architecture change', '', '- verdict: changes', '- why: A save gives up.', '- change: Saver.save: waits', ''].join('\n');
    const view = { key: 'p', change: checkChange(parseChange(words), { unread: 'x' }, () => null, []) };
    handle = lists.create({ threads: [thread('w', { part: 'plan/why', heading: 'Why', quote: 'gives up' })], ...kept });
    const deps = { t: (key: string) => key, icon: () => document.createElement('i') } as Parameters<typeof createChangeReport>[1];
    const report = withComments(TestBed.inject(Injector), { list: handle, part: 'plan' }, deps, (own) => createChangeReport(view, own));
    page = handle.page(report.element);
    document.body.append(page);
    await settle();
    expect(page.querySelector('mark')!.textContent).toBe('gives up');
    report.update({ ...view, key: 'drawn anew' });
    await settle();
    expect(page.querySelector('mark')!.textContent).toBe('gives up');
    // The shortcut takes what is selected in it.
    getSelection()!.selectAllChildren(page.querySelector('mark')!);
    TestBed.inject(KeybindingService).all().find(({ id }) => id === 'comments.add')!.run();
    expect(kept.onDrafts).toHaveBeenLastCalledWith({ begun: { part: 'plan/why', heading: 'cards.change.part.why', quote: 'gives up', text: '' }, replies: {} });
    getSelection()!.removeAllRanges();
    page.querySelector<HTMLElement>('[data-part="why"] .cr-comment')!.click();
    await settle();
    expect(card('draft')).not.toBeNull();
    type('draft', 'Why?');
    card('draft')!.querySelectorAll<HTMLElement>('button')[1]!.click();
    expect(kept.onAdd).toHaveBeenCalledWith({ part: 'plan/why', heading: 'cards.change.part.why', quote: 'A save gives up.' }, 'Why?');
    report.dispose();
  });

  it('comments on the one of equal words in a report that was selected', async () => {
    const words = ['### Architecture change', '', '- verdict: changes', '- why: A save waits, then a save asks.', '- change: Saver.save: waits', ''].join('\n');
    const view = { key: 'p', change: checkChange(parseChange(words), { unread: 'x' }, () => null, []) };
    handle = lists.create({ threads: [thread('w', { part: 'plan/why', heading: 'Why', quote: 'save', occurrence: 2 })], ...kept });
    const deps = { t: (key: string) => key, icon: () => document.createElement('i') } as Parameters<typeof createChangeReport>[1];
    const report = withComments(TestBed.inject(Injector), { list: handle, part: 'plan' }, deps, (own) => createChangeReport(view, own));
    page = handle.page(report.element);
    document.body.append(page);
    await settle();
    const mark = page.querySelector('mark')!;
    expect([mark.textContent, mark.previousSibling?.textContent]).toEqual(['save', 'A save waits, then a ']);
    getSelection()!.selectAllChildren(mark);
    page.querySelector<HTMLElement>('[data-part="why"] .cr-comment')!.click();
    expect(kept.onDrafts).toHaveBeenLastCalledWith({ begun: { part: 'plan/why', heading: 'cards.change.part.why', quote: 'save', occurrence: 2, text: '' }, replies: {} });
    getSelection()!.removeAllRanges();
    report.dispose();
  });
});
