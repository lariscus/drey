import { describe, expect, it, vi } from 'vitest';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>());
vi.mock('electron', () => ({ ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => void handlers.set(channel, handler) } }));

import { isId, isTurn, isTurnIndex, parseDeskTurn, registerConversationHandlers, turnProblem } from './conversation-handlers';
import { IPC_CHANNELS } from '../../shared/ipc-api';
import { type ConversationChats, AttachmentGate, ConversationTurns } from '../conversation';
import { BLOCK_DATA_MAX, type ResponderImpl, type TurnRequest, type TurnResult } from '../../shared/conversation';
import type { VaultAccess } from '../../shared/vault-tools';

const turn = { turnId: 't1', conversation: { id: null }, text: 'Hi' };

describe('isTurn (req-878; blocks since req-883)', () => {
  it('takes a turn with or without well-formed context blocks', () => {
    expect(isTurn(turn)).toBe(true);
    expect(isTurn({ ...turn, blocks: [] })).toBe(true);
    expect(isTurn({ ...turn, blocks: [{ source: 'base.document', text: 'OPEN DOCUMENT a.md' }] })).toBe(true);
  });

  it('refuses blocks that are not a list of a source and a text each', () => {
    expect(isTurn({ ...turn, blocks: 'OPEN DOCUMENT a.md' })).toBe(false);
    expect(isTurn({ ...turn, blocks: [{ source: 'base.document' }] })).toBe(false);
    expect(isTurn({ ...turn, blocks: [null] })).toBe(false);
    expect(isTurn({ ...turn, turnId: '' })).toBe(false);
  });
});

describe('parseDeskTurn (req-944): a window\'s turn as main takes it', () => {
  it('keeps the fields of a desk turn, checked, and never `remote` or an unknown field', () => {
    const sent = {
      ...turn,
      remote: true,
      vaults: ['v1', 3],
      web: 'yes',
      model: 'm',
      context: 'OLD',
      extra: { question: 'Hi' },
      attachments: [{ kind: 'file', path: 'a.md', text: 'x' }, { kind: 'image-data', mime: 'image/svg+xml', data: 'AAAA' }],
      injected: 1,
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // req-945: `extra` is dropped with every other field a desk turn does not have.
    expect(parseDeskTurn(sent)).toEqual({ ...turn, model: 'm', context: 'OLD', attachments: [{ kind: 'file', path: 'a.md', text: 'x' }] });
    warn.mockRestore();
    expect(parseDeskTurn({ ...turn, turnId: '' })).toBeNull();
  });

  it("review of req-944: a block's subject is a path or null with an optional text, or the turn is none", () => {
    const block = (subject: unknown) => ({ ...turn, blocks: [{ source: 'base.selection', text: 'SEL', subject }] });
    expect(parseDeskTurn(block({ path: 'a.md', text: 'x' }))).not.toBeNull();
    expect(parseDeskTurn(block({ path: null }))).not.toBeNull();
    for (const bad of [null, 'a.md', { path: 3 }, { path: 'a.md', text: 3 }, { text: 'x' }]) {
      expect(parseDeskTurn(block(bad))).toBeNull();
    }
  });

  it("review of 95f3e3f18: a block's data is a plain JSON object within its bound, or the turn is none", () => {
    const data = (value: unknown) => ({ ...turn, blocks: [{ source: 'assistant.ask', text: '', data: value }] });
    expect(parseDeskTurn(data({ noteKey: null, answers: [{ q: 'a', ticks: [1] }] }))?.blocks?.[0]?.data).toEqual({ noteKey: null, answers: [{ q: 'a', ticks: [1] }] });
    const deep = JSON.parse(`${'{"a":'.repeat(12)}1${'}'.repeat(12)}`) as unknown;
    for (const bad of [null, 'json', ['a'], { n: Number.NaN }, deep, { big: 'x'.repeat(BLOCK_DATA_MAX) }]) {
      expect(parseDeskTurn(data(bad))).toBeNull();
    }
  });

  it("review of 95f3e3f18: the note is taken checked — a vault note, an unsaved tab, a file outside the vaults; anything else is no turn", () => {
    const noted = (note: unknown) => parseDeskTurn({ ...turn, note });
    expect(noted({ path: 'a.md', vaultId: 'v1', text: 'x', injected: 1 })?.note).toEqual({ path: 'a.md', vaultId: 'v1', text: 'x' });
    expect(noted({ path: 'Untitled 1' })?.note).toEqual({ path: 'Untitled 1' });
    expect(noted({ path: 'C:/work/plan.md', text: 'p', external: false })?.note).toEqual({ path: 'C:/work/plan.md', external: true, text: 'p' });
    for (const bad of [null, 'a.md', { path: '' }, { path: 3 }, { path: 'a.md', vaultId: '' }, { path: 'a.md', text: 3 }, { path: 'C:/x.md', vaultId: 'v1' }]) {
      expect(noted(bad)).toBeNull();
    }
  });
});

describe('review of 0a957d78a: what main makes of a window turn, through the parse and the gate', () => {
  it('says what failed: the turn, a block by its index and source, the note', () => {
    expect(turnProblem(turn)).toBeNull();
    expect(turnProblem({ ...turn, text: 3 })).toBe('a turn names a responder, a turn id, its conversation and its text');
    expect(turnProblem({ ...turn, blocks: 'x' })).toBe("a turn's blocks are a list");
    expect(turnProblem({ ...turn, blocks: [{ source: 'a', text: '' }, { source: 'b' }] })).toBe('block 1 names no source and text');
    expect(turnProblem({ ...turn, blocks: [{ source: 'a', text: '', subject: 3 }] })).toBe('block 0 (a): its subject is a path or null, an optional text and an optional vault');
    expect(turnProblem({ ...turn, blocks: [{ source: 'a', text: '', data: 'x' }] })).toMatch(/^block 0 \(a\): its data is no plain JSON object/);
    expect(turnProblem({ ...turn, note: { path: 3 } })).toMatch(/^the turn's note is no note/);
  });

  /** A responder in main behind the real gate, a hosted model's rights: `closed/` is closed. */
  function desk() {
    const access: VaultAccess = { vaults: { v1: { source: 'main', pia: { default: 'open', folders: { 'main/closed': 'none' } } } } };
    const seen: TurnRequest[] = [];
    const responder: ResponderImpl = { id: 'echo', respond: (request) => (seen.push(request), Promise.resolve({ text: 'ok' })) };
    const gate = new AttachmentGate({
      activeVaultId: () => 'v1',
      knowsVault: (vaultId) => vaultId === 'v1',
      readsPrivate: () => false,
      access: () => access,
      realPath: (_vaultId, path) => Promise.resolve(path),
      readFile: () => Promise.resolve('from disk'),
      otherNames: () => Promise.resolve(false),
      outside: () => Promise.resolve({ refusal: null, private: false }),
    });
    const turns = new ConversationTurns(gate);
    turns.register(responder);
    const run = async (value: unknown) => {
      const parsed = parseDeskTurn(value);
      const result = await turns.runDesk('echo', parsed!, { delta: () => undefined, reasoning: () => undefined, step: () => undefined });
      return { seen: seen[seen.length - 1]!, result };
    };
    return { run };
  }

  const selection = (path: string | null, vaultId?: string) => ({ source: 'base.selection', text: 'SELECTION', subject: { path, text: 'picked', ...(vaultId === undefined ? {} : { vaultId }) } });

  it("a selection of a refused note stays behind with it; one of the admitted note rides", async () => {
    const { run } = desk();
    const refused = await run({ ...turn, blocks: [selection('closed/c.md')], note: { path: 'closed/c.md', vaultId: 'v1', text: 'closed text' } });
    expect([refused.seen.note, refused.seen.blocks]).toEqual([undefined, []]);
    expect(refused.result.refused).toEqual([{ path: 'closed/c.md', reason: 'closed' }]);
    const admitted = await run({ ...turn, blocks: [selection('notes/a.md')], note: { path: 'notes/a.md', vaultId: 'v1', text: 'open text' } });
    expect(admitted.seen.blocks).toEqual([selection('notes/a.md')]);
    expect(admitted.result.refused).toBeUndefined();
  });

  it('a selection of a file with no note in the turn is judged as that file; one of no path rides', async () => {
    const { run } = desk();
    const closed = await run({ ...turn, blocks: [selection('closed/c.md'), selection(null)] });
    expect(closed.seen.blocks).toEqual([selection(null)]);
    expect(closed.result.refused).toEqual([{ path: 'closed/c.md', reason: 'closed' }]);
    const open = await run({ ...turn, blocks: [selection('notes/b.md')] });
    expect(open.seen.blocks).toEqual([selection('notes/b.md')]);
  });

  it("858's third later change: the note chip off, a selection of a closed-folder file in its vault stays behind and is named", async () => {
    const { run } = desk();
    const chipOff = await run({ ...turn, blocks: [selection('closed/c.md', 'v1'), selection('notes/b.md', 'v9')] });
    expect(chipOff.seen.blocks).toEqual([]);
    expect(chipOff.result.refused).toEqual([{ path: 'closed/c.md', reason: 'closed' }, { path: 'notes/b.md', reason: 'outside' }]);
    // The note's path in another vault is another file: judged on its own.
    const other = await run({ ...turn, blocks: [selection('notes/a.md', 'v9')], note: { path: 'notes/a.md', vaultId: 'v1', text: 'open text' } });
    expect(other.seen.blocks).toEqual([]);
    expect(other.result.refused).toEqual([{ path: 'notes/a.md', reason: 'outside' }]);
  });
});

describe('the chat-note calls (req-945): an id and a turn index as a window sends them, checked', () => {
  it('takes a non-empty id and a whole, non-negative index — never a cast', () => {
    expect(['chats/a.md'].map(isId)).toEqual([true]);
    expect(['', 3, null, { id: 'x' }].map(isId)).toEqual([false, false, false, false]);
    expect([0, 4].map(isTurnIndex)).toEqual([true, true]);
    expect([-1, 1.5, '1', Number.NaN].map(isTurnIndex)).toEqual([false, false, false, false]);
  });
});

describe('the handlers as the window reaches them (D-312, D-313, D-314)', () => {
  const sender = { sender: { isDestroyed: () => false, send: () => undefined } };

  function wired(respond: ResponderImpl['respond']) {
    const turns = new ConversationTurns();
    turns.register({ id: 'assistant', respond }, 'assistant');
    const cuts: unknown[][] = [];
    const chats = { truncate: (...args: unknown[]) => (cuts.push(args), Promise.resolve('moved')) } as unknown as ConversationChats;
    registerConversationHandlers({ conversationTurns: turns, conversationChats: chats });
    const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(sender, ...args);
    return { call, cuts };
  }

  it("D-314: a written turn whose detail cannot cross to the window still arrives, and says what it lost", async () => {
    const { call } = wired(() => Promise.resolve({ text: 'Answer.', conversationId: 'chats/a.md', detail: { later: () => 'no clone' } }));
    const result = (await call(IPC_CHANNELS.conversationTurn, 'assistant', turn)) as TurnResult;
    expect(() => structuredClone(result)).not.toThrow();
    expect(result).toMatchObject({ text: 'Answer.', conversationId: 'chats/a.md', afterWrite: [{ step: 'detail' }] });
  });

  it("D-312: the caller the window names reaches main's judgement", async () => {
    const { call } = wired(() => Promise.resolve({ text: 'ok' }));
    const inChat = { ...turn, conversation: { id: 'chats/a.md' } };
    expect(((await call(IPC_CHANNELS.conversationTurn, 'assistant', inChat, 'tickets')) as TurnResult).declined).toBe('foreign-conversation');
    expect(((await call(IPC_CHANNELS.conversationTurn, 'assistant', inChat)) as TurnResult).text).toBe('ok');
    expect(((await call(IPC_CHANNELS.conversationTurn, 'assistant', inChat, '')) as TurnResult).error).toMatch(/caller/);
  });

  it('D-313: a restart names the words of every turn it cuts, and answers what the store did', async () => {
    const { call, cuts } = wired(() => Promise.resolve({ text: '' }));
    expect(() => call(IPC_CHANNELS.conversationChatsTruncate, 'chats/a.md', 2)).toThrow(/words/);
    expect(() => call(IPC_CHANNELS.conversationChatsTruncate, 'chats/a.md', 2, 'Why?')).toThrow(/words/);
    expect(() => call(IPC_CHANNELS.conversationChatsTruncate, 'chats/a.md', 2, [])).toThrow(/words/);
    expect(await call(IPC_CHANNELS.conversationChatsTruncate, 'chats/a.md', 2, ['Why?', 'Because.'])).toBe('moved');
    expect(cuts).toEqual([['chats/a.md', 2, ['Why?', 'Because.']]]);
  });
});
