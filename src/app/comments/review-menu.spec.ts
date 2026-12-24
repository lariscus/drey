import { ApplicationRef, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorPrefsService } from '../editor/editor-prefs.service';
import { I18nService } from '../i18n';
import { EditorService } from '../services/editor.service';
import { LogService } from '../services/log.service';
import { CommentsService } from './comments.service';
import { ReviewBridge } from './review-bridge.fixture';
import { CommentRevisers } from './comment-revisers.service';
import { ReviewMenu } from './review-menu';
import { SuggestionsService } from './suggestions.service';

/**
 * req-831 (the concept of req-776 D3, D8; board F): the one control of a note's comments and changes — there while
 * the note has a thread, with the count of the open cards and the state in its title; its menu holds the three
 * ways to show them (kept per machine), *Show resolved*, *Accept all* and *Reject all*.
 */
describe('ReviewMenu — the one control (req-831)', () => {
  const KEY = 'v1::concepts/chestnut.md';
  const PATH = 'concepts/chestnut.md';
  const BUFFER = '# Goal\n\nChestnut lends the hazelnut for a limited time.\n';
  const doc = { key: KEY, vaultId: 'v1', path: PATH, kind: 'text', existsOnDisk: true, bufferContent: BUFFER, savedContent: BUFFER };

  let svc: CommentsService;
  let bridge: ReviewBridge;
  let prefs: EditorPrefsService;
  let suggestions: { accept: ReturnType<typeof vi.fn>; reject: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<ReviewMenu>;
  /** The component's host, typed: the fixture's own element is ny. */
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;

  const tick = async (): Promise<void> => {
    TestBed.inject(ApplicationRef).tick();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const button = (): HTMLButtonElement | null => root().querySelector<HTMLButtonElement>('.review-btn');
  const rows = (): string[] => [...root().querySelectorAll<HTMLButtonElement>('.menu button')].map((row) => row.textContent?.trim() ?? '');

  /** A change of Pia's on the note; returns its id. */
  async function change(): Promise<string> {
    await svc.load(KEY);
    (await svc.load(KEY))!.suggestChange(BUFFER, BUFFER.replace('a limited time', 'ten minutes'), 'Pia', 'The note never says how long.');
    await svc.persist(KEY);
    await tick();
    return svc.loadedFor(KEY)!.threads()[0]!.root.id;
  }

  beforeEach(async () => {
    (window as unknown as { dreyApi: unknown }).dreyApi = (bridge = new ReviewBridge('Robert')).api;
    suggestions = { accept: vi.fn(async () => undefined), reject: vi.fn(async () => undefined) };
    TestBed.configureTestingModule({
      providers: [
        { provide: EditorService, useValue: { activePath: signal(KEY), openDocs: signal([doc]), docFor: (key: string) => (key === KEY ? doc : null) } },
        { provide: LogService, useValue: { record: vi.fn() } },
        { provide: SuggestionsService, useValue: suggestions },
        { provide: I18nService, useValue: { t: (key: string, params?: Record<string, unknown>) => (params === undefined ? key : `${key}:${JSON.stringify(params)}`), lookup: (key: string) => key } },
      ],
    });
    svc = TestBed.inject(CommentsService);
    prefs = TestBed.inject(EditorPrefsService);
    prefs.setReviewMarkup('simple');
    fixture = TestBed.createComponent(ReviewMenu);
    fixture.componentRef.setInput('vaultId', 'v1');
    fixture.componentRef.setInput('path', PATH);
    await svc.load(KEY);
    await tick();
  });

  afterEach(() => {
    fixture.destroy();
    delete (window as unknown as { dreyApi?: unknown }).dreyApi;
    prefs.setReviewMarkup('simple');
  });

  it('a note without a thread has no button', () => {
    expect(button()).toBeNull();
  });

  it('stands while the note has a thread: the count of the open cards, the state in the title', async () => {
    await change();
    expect(button()).not.toBeNull();
    expect(button()!.querySelector('.cnt')?.textContent?.trim()).toBe('1');
    expect(button()!.getAttribute('title')).toBe('comments.display.title:{"state":"comments.display.simple","count":1}');
    prefs.setReviewMarkup('hidden');
    await tick();
    expect(button()!.getAttribute('title')).toBe('comments.display.title:{"state":"comments.display.hidden","count":1}');
  });

  it('the menu holds the three states with the current one ticked, Show resolved, Accept all and Reject all', async () => {
    const id = await change();
    button()!.click();
    await tick();
    expect(rows()).toEqual(['comments.display.simple', 'comments.display.all', 'comments.display.hidden', 'comments.show_resolved', 'comments.expand_all', 'comments.accept_all', 'comments.reject_all']);
    const radios = [...root().querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    // Another state: kept for the machine.
    radios[1]!.click();
    await tick();
    expect(prefs.reviewMarkup()).toBe('all');
    expect(JSON.parse(localStorage.getItem('drey.editor') ?? '{}')).toMatchObject({ reviewMarkup: 'all' });
    expect(root().querySelector('.menu')).toBeNull();
    // Show resolved is a turn of the same switch the panel's header had.
    button()!.click();
    await tick();
    ([...root().querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]')][0]!).click();
    await tick();
    expect(svc.showResolved()).toBe(true);
    // Expand all cards is the lane's switch, off by default: a click turns it on, a second one off.
    expect(svc.expandAll()).toBe(false);
    for (const expected of [true, false]) {
      button()!.click();
      await tick();
      ([...root().querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]')][1]!).click();
      await tick();
      expect(svc.expandAll()).toBe(expected);
    }
    // The bulk acts settle every open change of this note.
    button()!.click();
    await tick();
    ([...root().querySelectorAll<HTMLButtonElement>('.menu button')].find((row) => row.textContent?.trim() === 'comments.accept_all'))!.click();
    expect(suggestions.accept).toHaveBeenCalledWith([id], KEY);
    button()!.click();
    await tick();
    ([...root().querySelectorAll<HTMLButtonElement>('.menu button')].find((row) => row.textContent?.trim() === 'comments.reject_all'))!.click();
    expect(suggestions.reject).toHaveBeenCalledWith([id], KEY);
  });

  it('req-849: Send to Pia stands while his messages wait and someone answers; a click sends them, and it is Stop while she answers', async () => {
    const send = (): HTMLButtonElement | null => root().querySelector<HTMLButtonElement>('.send-btn');
    const review = svc.loadedFor(KEY)!;
    review.addComment({ from: 2, to: 6 }, 'Robert', 'Which goal?', BUFFER);
    await svc.persist(KEY);
    await tick();
    // Nobody answers: no button.
    expect(send()).toBeNull();
    let finish: (value: null) => void = () => undefined;
    const cancel = vi.fn();
    const requests: unknown[] = [];
    TestBed.inject(CommentRevisers).register('assistant', (request) => {
      requests.push(request);
      return { done: new Promise<null>((resolve) => (finish = resolve)), cancel };
    });
    await vi.waitFor(async () => {
      await tick();
      expect(send()).not.toBeNull();
    });
    expect(send()!.querySelector('.cnt')?.textContent?.trim()).toBe('1');
    expect(send()!.getAttribute('title')).toContain('comments.send.title');
    send()!.click();
    await vi.waitFor(async () => {
      await tick();
      expect(send()?.classList.contains('working')).toBe(true);
    });
    expect(requests).toHaveLength(1);
    expect(send()!.getAttribute('title')).toBe('comments.send.stop');
    send()!.click();
    expect(cancel).toHaveBeenCalledOnce();
    finish(null);
    await vi.waitFor(async () => {
      await tick();
      expect(root().querySelector('.send-btn.working')).toBeNull();
    });
  });

  it('Accept all and Reject all leave a suggestion of another tool alone', async () => {
    const id = await change();
    bridge.elsewhere(PATH, (sidecar) =>
      sidecar.add({ id: 'f1', author: 'mrsf-lint', timestamp: '2026-12-22T10:00:00Z', text: 'Rename it.', type: 'suggestion', resolved: false, line: 1, selected_text: 'Goal' }),
    );
    svc.loadedFor(KEY)!.addComment({ from: 2, to: 6 }, 'Robert', 'Which goal?', BUFFER);
    await svc.persist(KEY);
    await tick();
    expect(svc.loadedFor(KEY)!.comments().map((c) => c.id)).toContain('f1');
    button()!.click();
    await tick();
    ([...root().querySelectorAll<HTMLButtonElement>('.menu button')].find((row) => row.textContent?.trim() === 'comments.reject_all'))!.click();
    expect(suggestions.reject).toHaveBeenCalledWith([id], KEY);
  });

  it('settles nothing while the note has no open change, and closes on Escape', async () => {
    await change();
    const review = svc.loadedFor(KEY)!;
    const thread = review.threads()[0]!;
    review.settle(thread.root.id, 'accepted');
    await svc.persist(KEY);
    await tick();
    // Settled, with Show resolved off: no card is shown, but the button stays — it is the way back to them.
    expect(button()).not.toBeNull();
    expect(button()!.querySelector('.cnt')?.textContent?.trim()).toBe('0');
    svc.showResolved.set(true);
    await tick();
    expect(button()!.querySelector('.cnt')?.textContent?.trim()).toBe('0');
    button()!.click();
    await tick();
    const bulk = [...root().querySelectorAll<HTMLButtonElement>('.menu button')].filter((row) => /accept_all|reject_all/.test(row.textContent ?? ''));
    expect(bulk.map((row) => row.disabled)).toEqual([true, true]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick();
    expect(root().querySelector('.menu')).toBeNull();
  });
});
