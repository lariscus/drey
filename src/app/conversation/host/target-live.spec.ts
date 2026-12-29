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
