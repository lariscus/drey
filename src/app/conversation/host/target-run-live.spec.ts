// @vitest-environment jsdom
/**
 * D-173: a ticket's running job in its chat, step by step. The target (the tickets plugin) hands the thread a
 * session's lines as they land and says the thread changed; the base draws each landing at once — the run's
 * set-up as its own quiet fold (SDK 1.128 `line.setup`), the worker's calls as tool rows folded by the count with
 * the newest call after it, its words as a reply, the working line while it works (SDK 1.128 `thread.working`).
 */
import { describe, expect, it } from 'vitest';
import { i18n } from '../../../../shared/i18n';
import type { ConversationMessage, ConversationTarget, ConversationThread, TranscriptEntry } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';
import { hostParts } from './composer-fixtures';
import { createTargetThread } from './target-view';
import { createTargetController } from './targets';
import { fakeTranscriptApi } from './transcript-fake';
import { targetTurns } from './turn-fake';

const AT = '2026-12-07T23:31:00Z';
const setup = (id: string, text: string): ConversationMessage => ({ id, role: 'agent', text, line: { time: '23:31', setup: true }, at: AT });
const call = (id: string, name: string, target: string, state: 'called' | 'done' = 'done'): ConversationMessage => ({
  id,
  role: 'agent',
  text: '',
  line: { time: '23:32', tool: { name, target, state } },
  at: '2026-12-07T23:32:00Z',
});

/** A run in the order its lines land: the set-up, then the worker. */
const SETUP = [
  setup('r:b0', 'handover: fresh — no repository: each run starts in a new home'),
  setup('r:b1', 'slot: Nutty Plan'),
  setup('r:b2', 'pool: nutty-plan/acorn-1, class standard on Nutty Plan'),
  setup('r:b3', 'route T-0007 → nutty-plan/acorn-1 on nutty-plan: class standard, free 50 %'),
  setup('r:b4', 'run permissions asked through OPENCODE_CONFIG_CONTENT — opencode 2.0.0 does not confirm that source'),
];

function world() {
  let thread: ConversationThread = { id: 'chat', title: 'T-0007', messages: [] };
  const listeners = new Set<() => void>();
  const target: ConversationTarget = {
    id: 't.mc',
    label: 'Pia',
    thread: () => Promise.resolve(thread),
    send: () => Promise.resolve(thread),
    act: () => Promise.resolve(thread),
    newThread: () => Promise.resolve(thread),
    onThreadChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const fake = fakeTranscriptApi();
  const api = {
    ...fake.api,
    i18n,
    backend: { invoke: () => Promise.resolve({}) },
    links: { onChange: () => () => undefined, parseInline: (text: string) => [{ kind: 'text', text }], open: () => Promise.resolve() },
    documents: { onChange: () => () => undefined, active: () => null },
    conversations: { cardRenderer: () => null, onCardRenderers: () => () => undefined, targets: () => [target], startTurn: targetTurns(() => [target]), onTargetsChange: () => () => undefined, select: () => undefined, onSelect: () => () => undefined },
  } as unknown as ConversationPanelApi;
  const controller = createTargetController(api, hostParts(api));
  const view = createTargetThread(api, controller);
  controller.subscribe(() => view.render());
  controller.select('t.mc');
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return {
    settle,
    /** The target's thread now holds `messages`, and it says so — as the tickets plugin's poll does. */
    land: async (messages: readonly ConversationMessage[], working: boolean) => {
      thread = { id: 'chat', title: 'T-0007', messages, ...(working ? { working: 'Working…' } : {}) };
      listeners.forEach((listener) => listener());
      await settle();
      return fake.entries();
    },
  };
}

const shape = (entries: readonly TranscriptEntry[]): readonly string[] =>
  entries.map((e) => (e.kind === 'fold' ? `fold:${e.label}${e.hint !== undefined ? ` · ${e.hint}` : ''}` : e.kind === 'notice' ? `notice:${e.tone ?? 'info'}:${e.text}` : e.kind === 'tool' ? `tool:${e.tool.name} ${e.tool.target ?? ''}` : e.kind));

describe('D-173: a running job in the ticket\'s chat, as it happens', () => {
  it('draws every landing at once: set-up apart, then each call, the words, the working line while it works', async () => {
    const w = world();
    await w.settle();
    // 1. The opening lines: one quiet fold named for what they are — no tool calls — and the working line.
    let entries = await w.land(SETUP, true);
    expect(shape(entries)).toEqual(['fold:Run setup', 'notice:working:Working…']);
    const fold = entries[0]!;
    expect(fold.kind === 'fold' ? fold.entries.map((e) => (e.kind === 'notice' ? e.tone : e.kind)) : []).toEqual(['quiet', 'quiet', 'quiet', 'quiet', 'quiet']);
    expect(fold.kind === 'fold' ? fold.open : true).toBeUndefined(); // folded until the reader opens it

    // 2. Its first call lands: a row of its own under the set-up.
    entries = await w.land([...SETUP, call('r:b5', 'Read', 'specs/roadmap.md', 'called')], true);
    expect(shape(entries)).toEqual(['fold:Run setup', 'tool:Read specs/roadmap.md', 'notice:working:Working…']);

    // 3. A second call: the calls fold by their count, the newest after it — the folded head still says what it does now.
    entries = await w.land([...SETUP, call('r:b5', 'Read', 'specs/roadmap.md'), call('r:b6', 'Grep', 'D-173')], true);
    expect(shape(entries)).toEqual(['fold:Run setup', 'fold:2 tool calls · Grep D-173', 'notice:working:Working…']);

    // 4. Its words between calls are a reply; the next calls start a new fold.
    const said: ConversationMessage = { id: 'r:b7', role: 'agent', text: 'The defect is in the poll.', author: 'Analysis', at: '2026-12-07T23:33:00Z' };
    entries = await w.land([...SETUP, call('r:b5', 'Read', 'specs/roadmap.md'), call('r:b6', 'Grep', 'D-173'), said, call('r:b8', 'Read', 'targets.ts')], true);
    expect(shape(entries)).toEqual(['fold:Run setup', 'fold:2 tool calls · Grep D-173', 'notice:quiet:Analysis', 'reply', 'tool:Read targets.ts', 'notice:working:Working…']);

    // 5. A hundred calls without a word are one folded line, not a hundred rows.
    const many = Array.from({ length: 100 }, (_, i) => call(`r:c${i}`, 'Read', `src/f${i}.ts`));
    entries = await w.land([...SETUP, ...many], true);
    expect(shape(entries)).toEqual(['fold:Run setup', 'fold:100 tool calls · Read src/f99.ts', 'notice:working:Working…']);

    // 6. The job ends: no working line; what it did stays above, folded.
    entries = await w.land([...SETUP, ...many], false);
    expect(shape(entries)).toEqual(['fold:Run setup', 'fold:100 tool calls · Read src/f99.ts']);
  });
});
