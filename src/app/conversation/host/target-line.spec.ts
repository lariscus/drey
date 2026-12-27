// @vitest-environment jsdom
/**
 * A plain line of a conversation target (SDK 1.64, req-336) — an engine event: since req-452 (board Transcript A) a
 * run of them between two replies folds into one quiet summary line, each a step row (icon, verb, ticket, meta) —
 * no card, no author, no button, no rule between turns.
 */
import { describe, expect, it } from 'vitest';
import { i18n } from '../../../../shared/i18n';
import type { ConversationMessage, ConversationTarget, ConversationThread } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';
import { hostParts } from './composer-fixtures';
import { createTargetThread } from './target-view';
import { createTargetController } from './targets';
import { fakeTranscriptApi } from './transcript-fake';
import { targetTurns } from './turn-fake';

const THREAD: ConversationThread = {
  id: 'chat',
  title: 'Chat',
  messages: [
    { id: 'm-0', role: 'user', text: 'Queue both' },
    { id: 'm-1', role: 'agent', text: 'Ben handed T-0149 to You', line: { time: '14:02' } },
    { id: 'm-2', role: 'agent', text: 'Both are queued.', author: 'Paul' },
  ],
};

describe('a plain line in a conversation thread (SDK 1.64)', () => {
  it('folds the line into a quiet step row, leaves the other messages their parts, and draws no turn rule', async () => {
    const target: ConversationTarget = {
      id: 't.mc',
      label: 'Mission Control',
      thread: () => Promise.resolve(THREAD),
      send: () => Promise.resolve(THREAD),
      act: () => Promise.resolve(THREAD),
      newThread: () => Promise.resolve(THREAD),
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
    await new Promise((resolve) => setTimeout(resolve, 0));

    const entries = fake.entries();
    const fold = entries.find((e) => e.kind === 'fold');
    expect(fold).toMatchObject({ label: 'Ben handed T-0149', time: '14:02' });
    expect(fold?.kind === 'fold' ? fold.entries : []).toEqual([
      { kind: 'tool', key: 'm:m-1', tool: { name: 'Ben handed', state: 'done', icon: 'arrow-right', time: '14:02', target: 'T-0149', result: 'to You' } },
    ]);
    // The other two messages stay the owner's words and the persona's reply, its author above it; no turn rule.
    expect(entries.map((e) => e.kind)).toEqual(['user', 'fold', 'notice', 'reply']);
  });

  it('keeps the words of a line that names no ticket whole on its fold (req-584: the line after the shaping go)', async () => {
    const go: ConversationThread = { id: 'chat', title: 'Chat', messages: [{ id: 'm-0-go', role: 'agent', text: 'Shaping done · one ticket · Plan started', line: { time: '09:05' } }] };
    const target: ConversationTarget = {
      id: 't.mc',
      label: 'Mission Control',
      thread: () => Promise.resolve(go),
      send: () => Promise.resolve(go),
      act: () => Promise.resolve(go),
      newThread: () => Promise.resolve(go),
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
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fake.entries().find((e) => e.kind === 'fold')).toMatchObject({ label: 'Shaping done · one ticket · Plan started', time: '09:05' });
  });

  it('gives each row of the fold its own time, and a line that opens something a row that calls act(id, open) — a line without one stays plain (D-153)', async () => {
    const lines: ConversationThread = {
      id: 'chat',
      title: 'Chat',
      messages: [
        { id: 'm-0', role: 'agent', text: 'Paul started planning T-0002', line: { time: '21:47', open: { id: 'line-open:T-0002', label: 'Open T-0002' } } },
        { id: 'm-1', role: 'agent', text: 'The breaker tripped on Ralf', line: { time: '21:55' } },
      ],
    };
    const acted: [string, string][] = [];
    const target: ConversationTarget = {
      id: 't.mc',
      label: 'Mission Control',
      thread: () => Promise.resolve(lines),
      send: () => Promise.resolve(lines),
      act: (cardId, actionId) => {
        acted.push([cardId, actionId]);
        return Promise.resolve(lines);
      },
      newThread: () => Promise.resolve(lines),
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
    await new Promise((resolve) => setTimeout(resolve, 0));

    const fold = fake.entries().find((e) => e.kind === 'fold');
    const rows = fold?.kind === 'fold' ? fold.entries : [];
    expect(rows.map((row) => (row.kind === 'tool' ? row.tool.time : null))).toEqual(['21:47', '21:55']);
    const [opens, plain] = rows;
    expect(opens?.kind === 'tool' ? opens.action?.label : null).toBe('Open T-0002');
    expect(plain?.kind === 'tool' ? plain.action : 'none').toBeUndefined();
    if (opens?.kind === 'tool') {
      opens.action?.run();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(acted).toEqual([['line-open:T-0002', 'open']]);
  });
});


describe('the log of a session in short lines (req-693, SDK 1.123 `line.tool`)', () => {
  const call = (id: string, name: string, target: string, state: 'running' | 'done' | 'failed' = 'done'): ConversationMessage => ({
    id,
    role: 'agent',
    text: `${name} ${target}`,
    line: { time: '14:03', tool: { name, target, state, ...(state === 'running' ? { startedAt: 1_700_000_000_000 } : {}) } },
    at: '2026-11-25T14:03:00Z',
  });
  const mount = async (messages: readonly ConversationMessage[]) => {
    const thread: ConversationThread = { id: 'chat', title: 'Chat', messages };
    const target: ConversationTarget = {
      id: 't.mc',
      label: 'Mission Control',
      thread: () => Promise.resolve(thread),
      send: () => Promise.resolve(thread),
      act: () => Promise.resolve(thread),
      newThread: () => Promise.resolve(thread),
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
    await new Promise((resolve) => setTimeout(resolve, 0));
    return fake.entries();
  };

  it("under an answer only the details button: the tokens are no words of the reply's row", async () => {
    const usage = { input: 350, output: 793, cacheRead: 73069, cacheWrite: 20422 };
    const entries = await mount([{ id: 'm-1', role: 'agent', text: 'Done.', usage }]);
    expect(entries.map((e) => e.kind)).toEqual(['reply']);
    const reply = entries[0];
    const tail = reply?.kind === 'reply' ? reply.metaNode?.() : undefined;
    expect([tail?.className, tail?.textContent]).toEqual(['tx-action tx-details', '']);
  });

  it('an answer without words that reported its tokens keeps the button, after its cards', async () => {
    const entries = await mount([{ id: 'm-1', role: 'agent', text: '', usage: { input: 1, output: 2 } }]);
    expect(entries.map((e) => [e.kind, e.key])).toEqual([['custom', 'm:m-1.details']]);
  });

  it('one call is its own quiet tool row, as the target hands it — not read as an engine event, and without a fold around it', async () => {
    const entries = await mount([call('m-1', 'Read', 'src/a.ts'), { id: 'm-2', role: 'agent', text: 'Done.' }]);
    expect(entries.map((e) => e.kind)).toEqual(['tool', 'reply']);
    expect(entries[0]).toEqual({ kind: 'tool', key: 'm:m-1', step: true, tool: { name: 'Read', target: 'src/a.ts', state: 'done' } });
  });

  it('a run of calls between two replies folds into one line that counts them, each call a row inside; a running call keeps its clock', async () => {
    const entries = await mount([
      { id: 'm-0', role: 'agent', text: 'Starting.' },
      call('m-1', 'Read', 'src/a.ts'),
      call('m-2', 'Edit', 'src/a.ts', 'failed'),
      call('m-3', 'Bash', 'npm test', 'running'),
    ]);
    expect(entries.map((e) => e.kind)).toEqual(['reply', 'fold']);
    const fold = entries[1];
    expect(fold).toMatchObject({ kind: 'fold', key: 'lines:m-1', label: '3 tool calls', time: '14:03' });
    const rows = fold?.kind === 'fold' ? fold.entries : [];
    expect(rows.map((row) => (row.kind === 'tool' ? [row.tool.name, row.tool.state, row.tool.startedAt ?? null] : null))).toEqual([
      ['Read', 'done', null],
      ['Edit', 'failed', null],
      ['Bash', 'running', 1_700_000_000_000],
    ]);
  });

  it("a worker's words under its profile are a reply with its name above, his input his bubble", async () => {
    const entries = await mount([
      { id: 'm-1', role: 'agent', text: 'Adding the parser.', author: 'Build', at: '2026-11-25T14:00:11Z' },
      { id: 'm-2', role: 'user', text: 'Keep it simple.', at: '2026-11-25T14:00:15Z' },
    ]);
    expect(entries.map((e) => [e.kind, e.kind === 'notice' ? e.text : e.kind === 'user' ? e.markdown : e.kind === 'reply' ? e.markdown : undefined])).toEqual([
      ['notice', 'Build'],
      ['reply', 'Adding the parser.'],
      ['user', 'Keep it simple.'],
    ]);
  });
});
