// @vitest-environment jsdom
/**
 * A streaming conversation target (SDK 1.63, D-76): the controller draws
 * the answer the target is writing after the owner's pending words, and the
 * folded Thinking block of the thread fills while the send is on its way —
 * it used to show only the finished turn.
 */
import { describe, expect, it } from 'vitest';
import { i18n } from '../../../../shared/i18n';
import type { ConversationMessage, ConversationTarget, ConversationThread, TranscriptEntry } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';
import { hostParts } from './composer-fixtures';
import { createTargetThread } from './target-view';
import { createTargetController } from './targets';
import { fakeTranscriptApi } from './transcript-fake';
import { targetTurns, turnVaultsFake } from './turn-fake';

const EMPTY: ConversationThread = { id: 'chat', title: 'Chat', messages: [] };
const FINISHED: ConversationThread = {
  id: 'chat',
  title: 'Chat',
  messages: [
    { id: 'm-0', role: 'user', text: 'Queue both' },
    { id: 'm-1', role: 'agent', text: 'Both are queued.', thought: 'Ben is free.' },
  ],
};

/** A target whose `send` hangs until `finish`, with a live answer the spec writes. */
function streamingTarget() {
  const liveListeners = new Set<() => void>();
  let live: ConversationMessage | readonly ConversationMessage[] | null = null;
  let finish: (thread: ConversationThread) => void = () => undefined;
  const target: ConversationTarget = {
    id: 't.mc',
    label: 'Mission Control',
    thread: () => Promise.resolve(EMPTY),
    send: () => new Promise<ConversationThread>((resolve) => (finish = resolve)),
    act: () => Promise.resolve(EMPTY),
    newThread: () => Promise.resolve(EMPTY),
    live: () => live,
    onLiveChange: (listener) => {
      liveListeners.add(listener);
      return () => liveListeners.delete(listener);
    },
  };
  const write = (message: ConversationMessage | readonly ConversationMessage[] | null): void => {
    live = message;
    liveListeners.forEach((listener) => listener());
  };
  return { target, write, finish: (thread: ConversationThread) => finish(thread), liveListeners };
}

function mount(target: ConversationTarget) {
  const fake = fakeTranscriptApi();
  const targetListeners = new Set<() => void>();
  const api = {
    ...fake.api,
    i18n,
    backend: { invoke: () => Promise.resolve({}) },
    links: { onChange: () => () => undefined, parseInline: (text: string) => [{ kind: 'text', text }], open: () => Promise.resolve() },
    documents: { onChange: () => () => undefined, active: () => null },
    conversations: {
      cardRenderer: () => null,
      onCardRenderers: () => () => undefined,
      ...turnVaultsFake(() => undefined),
      targets: () => [target],
      startTurn: targetTurns(() => [target]),
      onTargetsChange: (listener: () => void) => {
        targetListeners.add(listener);
        return () => targetListeners.delete(listener);
      },
      select: () => undefined, onSelect: () => () => undefined,
    },
  } as unknown as ConversationPanelApi;
  const controller = createTargetController(api, hostParts(api));
  const view = createTargetThread(api, controller);
  controller.subscribe(() => view.render());
  controller.select('t.mc');
  return { controller, view: { ...view, entries: fake.entries } };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
type Mounted = { entries(): readonly TranscriptEntry[] };
const thoughtOf = (view: Mounted): string | undefined => {
  const entry = view.entries().find((e) => e.kind === 'thinking');
  return entry?.kind === 'thinking' ? entry.text : undefined;
};
const progressOf = (view: Mounted): string | undefined => {
  const entry = view.entries().find((e) => e.key.endsWith('.progress'));
  return entry?.kind === 'notice' ? entry.text : undefined;
};
const spoken = (view: Mounted): string[] =>
  view.entries().flatMap((e) => (e.kind === 'user' ? [e.markdown ?? ''] : e.kind === 'reply' ? [e.markdown] : []));

describe('a streaming conversation target (D-76)', () => {
  it('fills the thought block and the answer before the turn resolves, and ends with the finished turn', async () => {
    const { target, write, finish } = streamingTarget();
    const { controller, view } = mount(target);
    await settle();
    const sending = controller.send('Queue both');
    expect(thoughtOf(view)).toBeUndefined();

    write({ id: 'live', role: 'agent', text: '', thought: 'ticket_read T-1 …' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(thoughtOf(view)).toBe('ticket_read T-1 …');

    write({ id: 'live', role: 'agent', text: 'On it.', thought: 'ticket_read T-1 …\nBen is free' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(thoughtOf(view)).toBe('ticket_read T-1 …\nBen is free');
    const said = spoken(view);
    expect(said[0]).toContain('Queue both');
    expect(said.at(-1)).toContain('On it.');
    expect(view.entries().find((e) => e.kind === 'reply')).toMatchObject({ live: true });
    expect(controller.busy()).toBe(true);

    write(null);
    finish(FINISHED);
    await sending;
    expect(controller.busy()).toBe(false);
    // The live message is gone; the finished turn stands once.
    expect(spoken(view)).toEqual(['Queue both', 'Both are queued.']);
    expect(thoughtOf(view)).toBe('Ben is free.');
  });

  it('gives the live thought one key across the repaints, so the transcript keeps it unfolded where the owner opened it', async () => {
    const { target, write, finish } = streamingTarget();
    const { controller, view } = mount(target);
    await settle();
    const sending = controller.send('Go');
    write({ id: 'live', role: 'agent', text: '', thought: 'one' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    const key = view.entries().find((e) => e.kind === 'thinking')?.key;
    write({ id: 'live', role: 'agent', text: '', thought: 'one two' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(view.entries().find((e) => e.kind === 'thinking')?.key).toBe(key);
    expect(thoughtOf(view)).toBe('one two');
    finish(FINISHED);
    await sending;
  });

  it('draws the quiet progress line of the live message and drops it with the live message (req-347)', async () => {
    const { target, write, finish } = streamingTarget();
    const { controller, view } = mount(target);
    await settle();
    const sending = controller.send('Shape it');
    write({ id: 'live', role: 'agent', text: '', thought: 'The ticket needs a scope.', progress: 'Writing · 40 words' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(progressOf(view)).toBe('Writing · 40 words');
    expect(thoughtOf(view)).toBe('The ticket needs a scope.');
    write({ id: 'live', role: 'agent', text: '', thought: 'Hmm' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(progressOf(view)).toBeUndefined();
    expect(thoughtOf(view)).toBe('Hmm');
    write({ id: 'live', role: 'agent', text: '', progress: 'Writing · 41 words' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(progressOf(view)).toBe('Writing · 41 words');
    write(null);
    finish(FINISHED);
    await sending;
    expect(progressOf(view)).toBeUndefined();
  });

  it('repaints a burst of deltas at most once per tick and not at all outside a send', async () => {
    const { target, write, finish, liveListeners } = streamingTarget();
    const { controller, view } = mount(target);
    await settle();
    write({ id: 'live', role: 'agent', text: 'idle', thought: 'idle' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(thoughtOf(view)).toBeUndefined();
    const sending = controller.send('Go');
    await settle(); // review of req-939: past the preparing (the chip's vaults, read for every send)
    let paints = 0;
    controller.subscribe(() => (paints += 1));
    for (let i = 0; i < 50; i++) {
      write({ id: 'live', role: 'agent', text: '', thought: `t${i}` });
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(paints).toBe(1);
    expect(thoughtOf(view)).toBe('t49');
    finish(FINISHED);
    await sending;
    controller.destroy();
    expect(liveListeners.size).toBe(0);
  });
});

/** req-778 (SDK 1.133): one tool call of the live turn as the step line a target answers. */
const row = (id: string, name: string, target: string, state: 'running' | 'done' | 'failed', result?: string): ConversationMessage => ({
  id,
  role: 'agent',
  text: '',
  at: '2026-12-08T10:00:00Z',
  line: { time: '10:00', tool: { name, target, state, ...(result === undefined ? {} : { result }) } },
});

describe('a live turn that answers a list (SDK 1.133, req-778)', () => {
  it('draws one call as its own tool row before the thinking and the answer', async () => {
    const { target, write, finish } = streamingTarget();
    const { controller, view } = mount(target);
    await settle();
    const sending = controller.send('Read T-1');
    write([row('live.tool.c1', 'vault_read', 'T-1', 'running'), { id: 'live', role: 'agent', text: '', thought: 'Looking' }]);
    await new Promise((resolve) => setTimeout(resolve, 150));
    const kinds = view.entries().map((e) => e.kind);
    expect(kinds.slice(-3)).toEqual(['tool', 'thinking', 'notice']);
    const tool = view.entries().find((e) => e.kind === 'tool');
    expect(tool).toMatchObject({ step: true, tool: { name: 'Read', icon: 'file-text', target: 'T-1', state: 'running' } });
    write(null);
    finish(FINISHED);
    await sending;
    expect(view.entries().some((e) => e.kind === 'tool')).toBe(false);
  });

  it('folds two or more calls as *N tool calls*, the newest after the count, each a row with its outcome', async () => {
    const { target, write, finish } = streamingTarget();
    const { controller, view } = mount(target);
    await settle();
    const sending = controller.send('Look around');
    write([
      row('live.tool.c1', 'vault_read', 'T-1', 'done'),
      row('live.tool.c2', 'vault_read', 'notes/a.md', 'failed', 'Error: not found'),
      row('live.tool.c3', 'vault_search', 'scope', 'running'),
      { id: 'live', role: 'agent', text: 'Half', thought: 'Thinking' },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 150));
    const fold = view.entries().find((e) => e.kind === 'fold');
    expect(fold).toMatchObject({ label: '3 tool calls', hint: 'Searched scope', steps: true });
    const rows = fold?.kind === 'fold' ? fold.entries.map((e) => (e.kind === 'tool' ? e.tool : null)) : [];
    expect(rows).toEqual([
      expect.objectContaining({ name: 'Read', state: 'done' }),
      expect.objectContaining({ name: 'Read', state: 'failed', result: 'Error: not found' }),
      expect.objectContaining({ name: 'Searched', state: 'running' }),
    ]);
    // The fold stands before the live answer, the answer still drawn live.
    const kinds = view.entries().map((e) => e.kind);
    expect(kinds.indexOf('fold')).toBeLessThan(kinds.indexOf('reply'));
    expect(view.entries().find((e) => e.kind === 'reply')).toMatchObject({ live: true, markdown: 'Half' });
    write(null);
    finish(FINISHED);
    await sending;
  });
});
