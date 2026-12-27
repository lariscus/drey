// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { i18n } from '../../../../shared/i18n';
import type { ConversationMessage, ConversationThread, TranscriptEntry } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';
import { createTargetThread, type ThreadVisibility } from './target-view';
import { WORKING_TICK_MS } from './working-line';
import type { TargetController } from './targets';

/**
 * The message seam on the base host (req-941, SDK 1.166): what the Assistant's chat draws and a target can now hand the
 * base as data — the owner's images and buttons, the turn's steps worded by the target, the durations, a notice he can
 * dismiss, the working line's clock from when the work began.
 */

function fixture(messages: readonly ConversationMessage[], extra: Partial<ConversationThread> = {}, visibility: ThreadVisibility = {}) {
  const rendererListeners = new Set<() => void>();
  let entries: readonly TranscriptEntry[] = [];
  let renders = 0;
  const element = document.createElement('div');
  const acted: [string, string][] = [];
  const opened: string[] = [];
  let busy = false;
  let since: number | null = null;
  let dismissed = 0;
  let dismissable = false;
  let own = true;
  let note: object | null = null;
  const docListeners = new Set<(event: { type: string }) => void>();
  const thread: ConversationThread = { id: 'chat', title: 'Chat', messages, ...extra };
  const targets = {
    activeId: () => 't.mc',
    active: () => null,
    thread: () => thread,
    busy: () => busy,
    busySince: () => since,
    noticeDismiss: () => (dismissable ? () => void (dismissed += 1) : null),
    choices: () => null,
    act: (cardId: string, actionId: string) => {
      acted.push(['card', `${cardId}:${actionId}`]);
      return Promise.resolve();
    },
    messageActions: () => own,
    actMessage: (messageId: string, actionId: string) => {
      acted.push([messageId, actionId]);
      return Promise.resolve();
    },
    subscribe: () => () => undefined,
  } as unknown as TargetController;
  const api = {
    i18n,
    documents: {
      open: (path: string, _line?: number, opts?: { vaultId?: string }) => {
        opened.push(opts?.vaultId === undefined ? path : `${opts.vaultId}:${path}`);
        return Promise.resolve();
      },
      active: () => note,
      onChange: (listener: (event: { type: string }) => void) => {
        docListeners.add(listener);
        return () => docListeners.delete(listener);
      },
    },
    links: { onChange: () => () => undefined, parseInline: (text: string) => [{ kind: 'text', text }] },
    ui: {
      icon: () => document.createElement('span'),
      state: () => document.createElement('p'),
      createTranscript: () => ({
        element,
        update: (next: readonly TranscriptEntry[]) => {
          renders += 1;
          entries = next;
        },
        dispose: () => undefined,
      }),
      createQuestionCard: () => ({ element: document.createElement('div'), update: () => undefined }),
    },
    editor: { handOverCard: () => null },
    conversations: {
      cardRenderer: () => null,
      onCardRenderers: (listener: () => void) => {
        rendererListeners.add(listener);
        return () => rendererListeners.delete(listener);
      },
    },
  } as unknown as ConversationPanelApi;
  const view = createTargetThread(api, targets, visibility);
  return {
    view,
    element,
    entries: () => {
      view.render();
      return entries;
    },
    acted,
    opened,
    setBusy: (value: boolean, at: number | null) => {
      busy = value;
      since = at;
    },
    dismissable: () => {
      dismissable = true;
    },
    dismissed: () => dismissed,
    withoutMessageActions: () => {
      own = false;
    },
    openNote: (open: boolean) => {
      note = open ? { path: 'a.md' } : null;
      docListeners.forEach((listener) => listener({ type: 'active-changed' }));
    },
    docEvent: (type: string) => docListeners.forEach((listener) => listener({ type })),
    renderersChanged: () => rendererListeners.forEach((listener) => listener()),
    renders: () => renders,
    docListenerCount: () => docListeners.size,
  };
}

const find = <K extends TranscriptEntry['kind']>(entries: readonly TranscriptEntry[], kind: K): Extract<TranscriptEntry, { kind: K }>[] =>
  entries.filter((entry): entry is Extract<TranscriptEntry, { kind: K }> => entry.kind === kind);

describe('the links of a thread', () => {
  it.each([[true, true], [undefined, false]])('are drawn with their whole address where a message says so (%s)', (fullAddresses, full) => {
    const f = fixture([{ id: 'a', role: 'agent', text: 'x', ...(fullAddresses === undefined ? {} : { fullAddresses }) }]);
    f.entries();
    expect(f.element.classList.contains('is-full-addresses')).toBe(full);
  });
});

describe('the message seam on the base host (req-941)', () => {
  it("draws the owner's images, a vault image opening its tab, and his message's buttons through the target", () => {
    const f = fixture([
      {
        id: 'u1',
        role: 'user',
        text: 'Look at this',
        images: [{ path: 'img/plan.png', alt: 'plan', title: 'img/plan.png' }],
        actions: [{ id: 'replay', label: 'Ask again', icon: 'rotate-ccw' }, { id: 'copy', label: 'Copy' }],
      },
    ]);
    const [user] = find(f.entries(), 'user');
    expect(user?.images?.map((image) => [image.path, image.alt, image.title])).toEqual([['img/plan.png', 'plan', 'img/plan.png']]);
    user?.images?.[0]?.open?.();
    expect(f.opened).toEqual(['img/plan.png']);
    expect(user?.actions?.map((action) => [action.id, action.icon])).toEqual([
      ['replay', 'rotate-ccw'],
      ['copy', 'copy'],
    ]);
    user?.actions?.[0]?.run();
    // Review of req-941: a message's button is the target's `actOnMessage`, never a card's `act`.
    expect(f.acted).toEqual([['u1', 'replay']]);
  });

  it('puts what the answer was given under his words, and says when there is nothing any more (ADR-0166)', () => {
    const given = [{ text: 'A folder can be missing.', from: 'Revisit · T-0018' }];
    const f = fixture([{ id: 'u1', role: 'user', text: 'Where?', given }, { id: 'u2', role: 'user', text: 'And now?' }, { id: 'u3', role: 'user', text: 'Now?', given: [] }]);
    expect(f.entries().map((entry) => entry.kind)).toEqual(['user', 'given', 'user', 'user', 'given']);
    expect(find(f.entries(), 'given').map((entry) => [entry.label, entry.items])).toEqual([['Given 1 memory', given], ['Given no memories', []]]);
  });

  it("draws no button of the target's for a target without `actOnMessage`, and none on the message being written", () => {
    const f = fixture([{ id: 'u1', role: 'user', text: 'Hi', actions: [{ id: 'replay', label: 'Ask again' }, { id: 'copy', label: 'Copy' }] }]);
    f.withoutMessageActions();
    expect(find(f.entries(), 'user')[0]?.actions?.map((action) => action.id)).toEqual(['copy']);
    const live = fixture([{ id: 'live', role: 'agent', text: 'Writing', actions: [{ id: 'retry', label: 'Retry' }] }]);
    expect(find(live.entries(), 'reply')[0]?.actions).toBeUndefined();
  });

  it('rests a button that needs an open note until one is open, judged as it draws (SDK 1.166 `needs`)', () => {
    const f = fixture([{ id: 'a1', role: 'agent', text: 'Paste me', actions: [{ id: 'insert', label: 'Insert', needs: 'open-note' }] }]);
    expect(find(f.entries(), 'reply')[0]?.actions?.[0]?.disabled).toBe(true);
    f.openNote(true);
    expect(find(f.entries(), 'reply')[0]?.actions?.[0]?.disabled).toBeUndefined();
  });

  it('reads a vault image from its own vault; draws an inline src before the path, never a remote or file one, never a path out of the vault', () => {
    const f = fixture([
      {
        id: 'u1',
        role: 'user',
        text: 'Pictures',
        images: [
          { path: 'img/a.png', vaultId: 'work', alt: 'a' },
          { src: 'data:image/png;base64,AA==', path: 'img/b.png', alt: 'b' },
          { src: 'https://example.com/track.png', path: 'img/c.png', alt: 'c' },
          { src: 'file:///C:/secret.png', alt: 'd' },
          { path: '../outside.png', alt: 'e' },
          { path: 'C:/abs.png', alt: 'f' },
        ],
      },
    ]);
    const images = find(f.entries(), 'user')[0]?.images ?? [];
    expect(images.map((image) => [image.alt, image.src ?? null, image.path ?? null])).toEqual([
      ['a', null, 'img/a.png'],
      ['b', 'data:image/png;base64,AA==', 'img/b.png'],
      ['c', null, 'img/c.png'],
    ]);
    expect(images[0]?.vaultId).toBe('work');
    images[0]?.open?.();
    expect(f.opened).toEqual(['work:img/a.png']);
  });

  it("copies on the host's own Copy without a call to the target; a message without buttons has none of his", () => {
    const write = vi.fn(() => Promise.resolve());
    // Defined, never assigned, and put back after (docs/testing-flakes.md): another spec of this worker may have left a
    // read-only clipboard, and a later one meets the page as it was.
    const before = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    try {
      const f = fixture([
        { id: 'u1', role: 'user', text: 'plain' },
        { id: 'a1', role: 'agent', text: 'Answer', actions: [{ id: 'copy', label: 'Copy' }, { id: 'retry', label: 'Retry', icon: 'rotate-ccw' }] },
      ]);
      const entries = f.entries();
      expect(find(entries, 'user')[0]?.actions).toBeUndefined();
      const reply = find(entries, 'reply')[0]!;
      reply.actions?.find((action) => action.id === 'copy')?.run();
      expect(write).toHaveBeenCalledWith('Answer');
      expect(f.acted).toEqual([]);
    } finally {
      if (before === undefined) {
        Reflect.deleteProperty(navigator, 'clipboard');
      } else {
        Object.defineProperty(navigator, 'clipboard', before);
      }
    }
  });

  it("keeps the host's Copy on a reply that names no buttons, and rests the target's buttons while it works", () => {
    const f = fixture([{ id: 'a1', role: 'agent', text: 'Answer', actions: [{ id: 'retry', label: 'Retry' }] }]);
    expect(find(f.entries(), 'reply')[0]?.actions?.[0]?.disabled).toBeUndefined();
    f.setBusy(true, 1000);
    expect(find(f.entries(), 'reply')[0]?.actions?.[0]?.disabled).toBe(true);
    const plain = fixture([{ id: 'a1', role: 'agent', text: 'Answer' }]);
    expect(find(plain.entries(), 'reply')[0]?.actions?.map((action) => action.id)).toEqual(['copy']);
  });

  it("folds the turn's steps as the target words them, with how long they and the thinking ran, before the text", () => {
    const f = fixture([
      {
        id: 'a1',
        role: 'agent',
        text: 'Done.',
        thought: 'Let me look',
        thinkingMs: 4000,
        steps: {
          label: '2 reads · 1 edit',
          alert: '1 failed',
          ms: 6000,
          tools: [
            { name: 'Read', state: 'done', target: 'a.md' },
            { name: 'Edited', state: 'running', target: 'b.md' },
          ],
        },
      },
    ]);
    const entries = f.entries();
    expect(entries.map((entry) => entry.kind)).toEqual(['thinking', 'fold', 'reply']);
    expect(find(entries, 'thinking')[0]?.duration).toBe('4s');
    const long = fixture([{ id: 'a2', role: 'agent', text: 'Slow', thought: 'Long', thinkingMs: 120_000, steps: { label: '1 read', ms: 150_000, tools: [{ name: 'Read', state: 'done' }] } }]);
    const slow = long.entries();
    expect([find(slow, 'thinking')[0]?.duration, find(slow, 'fold')[0]?.duration]).toEqual(['2 min', '3 min']);
    const fold = find(entries, 'fold')[0]!;
    expect([fold.label, fold.alert, fold.duration, fold.steps]).toEqual(['2 reads · 1 edit', '1 failed', '6s', true]);
    expect(fold.entries.map((entry) => (entry.kind === 'tool' ? [entry.tool.name, entry.tool.state, entry.step] : null))).toEqual([
      ['Read', 'done', true],
      ['Edited', 'running', true],
    ]);
  });

  it("leaves how long the answer took to the reply's details button, and draws none where nothing is known", () => {
    const f = fixture([
      { id: 'a1', role: 'agent', text: 'Quick', durationMs: 20_000 },
      { id: 'a2', role: 'agent', text: 'Bare' },
    ]);
    const replies = find(f.entries(), 'reply');
    expect(replies[0]?.metaNode?.().textContent).toBe('');
    expect([replies[1]?.meta, replies[1]?.metaNode]).toEqual([undefined, undefined]);
  });

  it('lets him dismiss a notice the target can take away; any other stays a quiet line', () => {
    const quiet = fixture([{ id: 'a1', role: 'agent', text: 'Hi' }], { notice: 'Model is off' });
    const plain = find(quiet.entries(), 'notice').find((entry) => entry.key === 'notice')!;
    expect([plain.tone, plain.dismiss]).toEqual(['quiet', undefined]);
    const f = fixture([{ id: 'a1', role: 'agent', text: 'Hi' }], { notice: 'Model is off' });
    f.dismissable();
    const notice = find(f.entries(), 'notice').find((entry) => entry.key === 'notice')!;
    expect(notice.tone).toBeUndefined();
    notice.dismiss?.();
    expect(f.dismissed()).toBe(1);
  });

  it("counts the working line's clock from when the work began", () => {
    const f = fixture([{ id: 'u1', role: 'user', text: 'Go' }]);
    f.setBusy(true, 1234);
    const working = find(f.entries(), 'notice').find((entry) => entry.key === 'working')!;
    expect([working.tone, working.since]).toEqual(['working', 1234]);
  });
});

describe('the editor is listened to only while the view stands, and only for which note is open (review of req-941)', () => {
  it('redraws a thread with a `needs` button when the open note changes, never on a keystroke or a selection, and stops on destroy', () => {
    const f = fixture([{ id: 'a1', role: 'agent', text: 'Paste me', actions: [{ id: 'insert', label: 'Insert', needs: 'open-note' }] }]);
    f.entries();
    const before = f.renders();
    f.docEvent('buffer-changed');
    f.docEvent('selection-changed');
    expect(f.renders()).toBe(before);
    f.openNote(true);
    expect(f.renders()).toBe(before + 1);
    expect(f.docListenerCount()).toBe(1);
    f.view.destroy();
    expect(f.docListenerCount()).toBe(0);
  });
});

describe("the thread's visibility has one owner (review of req-943, later change)", () => {
  it('stays hidden over the open chat list when its working tick, a renderer or a document change redraws it', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-14T10:00:00Z'));
      let listOpen = false;
      const f = fixture([], { working: 'Reading the ticket', workingSince: '2026-12-14T09:59:50Z' }, { thread: () => !listOpen, tray: () => !listOpen });
      f.view.render();
      expect(f.view.node.hidden).toBe(false);
      listOpen = true;
      f.view.render();
      vi.advanceTimersByTime(WORKING_TICK_MS * 2);
      f.renderersChanged();
      f.docEvent('active-changed');
      expect([f.view.node.hidden, f.view.tray.hidden]).toEqual([true, true]);
      listOpen = false;
      f.view.render();
      expect(f.view.node.hidden).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops its working tick while hidden, and lets its listeners go on destroy', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-14T10:00:00Z'));
      let shown = true;
      const f = fixture([], { working: 'Reading the ticket', workingSince: '2026-12-14T09:59:50Z' }, { thread: () => shown });
      f.view.render();
      shown = false;
      f.view.render();
      const before = f.renders();
      vi.advanceTimersByTime(WORKING_TICK_MS * 3);
      expect(f.renders()).toBe(before);
      shown = true;
      f.view.render();
      f.view.destroy();
      const after = f.renders();
      vi.advanceTimersByTime(WORKING_TICK_MS * 3);
      f.renderersChanged();
      expect(f.renders()).toBe(after);
    } finally {
      vi.useRealTimers();
    }
  });
});
