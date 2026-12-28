import { describe, expect, it } from 'vitest';
import { ConversationTurns } from './conversation-turns';
import { AttachmentGate } from './attachment-gate';
import { TurnProject } from './turn-project';
import type { VaultStatus } from '../../shared/plugin-api/vault-types';
import type { ResponderImpl, TurnRequest, TurnSink, TurnStep } from '../../shared/conversation';

const turn = (turnId: string): TurnRequest => ({ turnId, conversation: { id: null }, text: 'Hello' });

function recordingSink() {
  const events: string[] = [];
  const sink: TurnSink = {
    delta: (text) => events.push(`delta:${text}`),
    reasoning: (text) => events.push(`reasoning:${text}`),
    step: (step: TurnStep) => events.push(`step:${step.phase}:${step.name}`),
  };
  return { events, sink };
}

/** A responder that streams, then waits for Stop or `finish`. */
function waitingResponder(id = 'echo') {
  let finish: (text: string) => void = () => undefined;
  const signals: AbortSignal[] = [];
  const responder: ResponderImpl = {
    id,
    respond: (request, sink, signal) => {
      signals.push(signal);
      sink.delta('Hel');
      sink.step({ phase: 'start', id: 'c1', name: 'vault_read', argsJson: '{}' });
      return new Promise((resolve) => {
        finish = (text) => resolve({ text });
        if (signal.aborted) {
          resolve({ text: '', cancelled: true });
        }
        signal.addEventListener('abort', () => resolve({ text: '', cancelled: true }), { once: true });
      });
    },
  };
  return { responder, signals, finish: (text: string) => finish(text) };
}

describe('ConversationTurns (req-878)', () => {
  it('runs a turn on the registered responder and hands its sink what streams', async () => {
    const turns = new ConversationTurns();
    const echo = waitingResponder();
    turns.register(echo.responder);
    const { events, sink } = recordingSink();
    const running = turns.run('echo', turn('t1'), sink);
    echo.finish('Hello back');
    expect(await running).toEqual({ text: 'Hello back' });
    expect(events).toEqual(['delta:Hel', 'step:start:vault_read']);
  });

  it('Stop aborts the turn\'s signal, and only that turn\'s', async () => {
    const turns = new ConversationTurns();
    const a = waitingResponder('a');
    const b = waitingResponder('b');
    turns.register(a.responder);
    turns.register(b.responder);
    const runA = turns.run('a', turn('ta'), recordingSink().sink);
    const runB = turns.run('b', turn('tb'), recordingSink().sink);
    expect(turns.cancel('ta')).toBe(true);
    expect(await runA).toEqual({ text: '', cancelled: true });
    expect(b.signals[0]!.aborted).toBe(false);
    b.finish('still here');
    expect(await runB).toEqual({ text: 'still here' });
  });

  it('Stop reaches the reading of what a turn carries, and the turn then ends as stopped', async () => {
    const admitting: AbortSignal[] = [];
    const slowGate = {
      admit: (_attachments: unknown, options: { signal?: AbortSignal }) =>
        new Promise((resolve) => {
          admitting.push(options.signal!);
          options.signal!.addEventListener('abort', () => resolve({ admitted: [], refused: [] }), { once: true });
        }),
    } as unknown as AttachmentGate;
    const turns = new ConversationTurns(slowGate);
    turns.register(waitingResponder().responder);
    const running = turns.runDesk('echo', { ...turn('slow'), attachments: [{ kind: 'file', path: 'a.pdf' }] }, recordingSink().sink);
    await Promise.resolve();
    expect(admitting).toHaveLength(1);
    turns.cancel('slow');
    expect(await running).toMatchObject({ cancelled: true });
  });

  it('a Stop that arrives before its turn starts it aborted', async () => {
    const turns = new ConversationTurns();
    const echo = waitingResponder();
    turns.register(echo.responder);
    expect(turns.cancel('early')).toBe(false);
    const result = await turns.run('echo', turn('early'), recordingSink().sink);
    expect(echo.signals[0]!.aborted).toBe(true);
    expect(result.cancelled).toBe(true);
  });

  it('marks a turn cancelled when its responder answered after Stop, and turns a rejection into the error', async () => {
    const turns = new ConversationTurns();
    turns.register({
      id: 'late',
      respond: (_request, _sink, signal) => new Promise((resolve) => signal.addEventListener('abort', () => resolve({ text: 'partial' }), { once: true })),
    });
    turns.register({ id: 'broken', respond: () => Promise.reject(new Error('no model is selected')) });
    const late = turns.run('late', turn('tl'), recordingSink().sink);
    turns.cancel('tl');
    expect(await late).toEqual({ text: 'partial', cancelled: true });
    expect(await turns.run('broken', turn('tb'), recordingSink().sink)).toEqual({ text: '', error: 'no model is selected' });
  });

  it("D-314's review: a responder that rejects after Stop, before it wrote anything, ends cancelled (the Assistant's engine does)", async () => {
    const turns = new ConversationTurns();
    turns.register({
      id: 'aborted',
      respond: (_request, _sink, signal) =>
        new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true })),
    });
    const running = turns.run('aborted', turn('ta'), recordingSink().sink);
    turns.cancel('ta');
    expect(await running).toEqual({ text: '', cancelled: true });
  });

  it('answers an error for a responder nobody registered, refuses a second one under a taken id, and lets go of one unregistered', async () => {
    const turns = new ConversationTurns();
    expect((await turns.run('nobody', turn('t'), recordingSink().sink)).error).toContain('nobody');
    const off = turns.register(waitingResponder('x').responder);
    const second = waitingResponder('x').responder;
    turns.register(second)();
    expect(turns.responder('x')).not.toBe(second);
    expect(turns.has('x')).toBe(true);
    off();
    expect(turns.has('x')).toBe(false);
  });
});

describe('a turn while another project is opened (ADR-0149)', () => {
  it('is admitted, asked and answered in the project it was sent from, whenever the switch comes', async () => {
    let front = 'a';
    const vault = (id: string): VaultStatus => ({ id, name: id, path: `E:/${id}`, exists: true, active: true });
    const project = new TurnProject({
      activeVaultId: () => front,
      listVaults: () => [vault(front)],
      listAllVaults: () => ['a', 'b'].map(vault),
      listWorkspaces: () => ['a', 'b'].map((id) => ({ id, name: id, color: '', icon: '', purpose: '', active: id === front, sources: [] })),
    });
    const judgedIn: string[] = [];
    const gate = new AttachmentGate({
      activeVaultId: () => project.activeVaultId(),
      knowsVault: (id) => project.listVaults().some((one) => one.id === id),
      readsPrivate: () => false,
      access: () => (judgedIn.push(project.listWorkspaces().find(({ active }) => active)!.id), undefined),
      realPath: async (_vaultId, path) => ((front = 'b'), path),
      readFile: async (vaultId) => `from ${vaultId}`,
      otherNames: async () => false,
      outside: async () => ({ refusal: null, private: false }),
    });
    const turns = new ConversationTurns(gate, undefined, (work) => project.within(work));
    const seen: unknown[] = [];
    turns.register({
      id: 'echo',
      respond: async (request) => {
        seen.push(request.attachments, request.note, project.activeVaultId(), project.listVaults().map(({ id }) => id));
        return { text: 'ok' };
      },
    });
    const result = await turns.runDesk('echo', { ...turn('t1'), attachments: [{ kind: 'file', path: 'x.md' }], note: { path: 'n.md', vaultId: 'a' } }, recordingSink().sink);
    expect(front).toBe('b');
    expect(result).toEqual({ text: 'ok' });
    expect(seen).toEqual([[{ kind: 'file', path: 'x.md', text: 'from a', vaultId: 'a' }], { path: 'n.md', vaultId: 'a', text: 'from a' }, 'a', ['a']]);
    expect(new Set(judgedIn)).toEqual(new Set(['a']));
    expect(project.activeVaultId()).toBe('b');
  });
});

describe('a window\'s turn and a relay\'s turn (req-944, D-253)', () => {
  function recording() {
    const seen: TurnRequest[] = [];
    const responder: ResponderImpl = {
      id: 'echo',
      servesRemote: true,
      respond: (request) => {
        seen.push(request);
        return Promise.resolve({ text: 'ok' });
      },
    };
    const gate = new AttachmentGate({
      activeVaultId: () => 'v1',
      knowsVault: (vaultId) => vaultId === 'v1',
      readsPrivate: () => false,
      access: () => undefined,
      realPath: (_vaultId, path) => Promise.resolve(path),
      readFile: () => Promise.resolve('from disk'),
      otherNames: () => Promise.resolve(false),
      outside: () => Promise.resolve({ refusal: null, private: false }),
    });
    const turns = new ConversationTurns(gate);
    turns.register(responder);
    return { turns, seen };
  }

  it('a window cannot mark its turn remote, and its files ride as main read them', async () => {
    const { turns, seen } = recording();
    const request: TurnRequest = { ...turn('t1'), remote: true, vaults: ['v1'], attachments: [{ kind: 'file', path: 'a.md', text: 'forged' }, { kind: 'file', path: '../x.md' }] };
    const result = await turns.runDesk('echo', request, recordingSink().sink);
    expect(seen[0]).toEqual({ ...turn('t1'), vaults: ['v1'], attachments: [{ kind: 'file', path: 'a.md', text: 'from disk', vaultId: 'v1' }] });
    // Milestone 857's later change (B3): what main left out comes back on the result, named with its reason.
    expect(result.refused).toEqual([{ path: '../x.md', reason: 'outside' }]);
  });

  it('review of 95f3e3f18: the note rides as main decided it; a refused one is left out and named', async () => {
    const { turns, seen } = recording();
    await turns.runDesk('echo', { ...turn('n1'), note: { path: 'a.md', vaultId: 'v1', text: 'live' } }, recordingSink().sink);
    expect(seen[0]?.note).toEqual({ path: 'a.md', vaultId: 'v1', text: 'live' });
    const result = await turns.runDesk('echo', { ...turn('n2'), note: { path: 'a.md', vaultId: 'other' } }, recordingSink().sink);
    expect(seen[1]?.note).toBeUndefined();
    expect(result.refused).toEqual([{ path: 'a.md', reason: 'outside' }]);
  });

  it('what the responder could not hand to its model is named beside what main left out', async () => {
    const { turns } = recording();
    turns.register({ id: 'blind', respond: () => Promise.resolve({ text: 'ok', refused: [{ path: 'a.png', reason: 'unsupported' }] }) });
    const result = await turns.runDesk('blind', { ...turn('t1'), attachments: [{ kind: 'file', path: '../x.md' }] }, recordingSink().sink);
    expect(result.refused).toEqual([{ path: '../x.md', reason: 'outside' }, { path: 'a.png', reason: 'unsupported' }]);
  });

  it("a relay's turn is marked and reduced before the responder sees it", async () => {
    const { turns, seen } = recording();
    await turns.runRemote('echo', { ...turn('t2'), vaults: ['v1'], web: true, blocks: [{ source: 'base.document', text: 'NOTE' }], note: { path: 'a.md', vaultId: 'v1', text: 'x' } }, recordingSink().sink);
    expect(seen[0]).toEqual({ ...turn('t2'), vaults: [], web: true, remote: true });
  });

  it("milestone 857's later change: a relay's turn reaches only a responder that declares it serves one", async () => {
    const { turns, seen } = recording();
    turns.register({ id: 'desk', respond: () => Promise.resolve({ text: 'read the vault' }) });
    const refused = await turns.runRemote('desk', turn('t3'), recordingSink().sink);
    expect(refused.error).toMatch(/takes no remote turn/);
    expect(await turns.runRemote('nobody', turn('t4'), recordingSink().sink)).toEqual({ text: '', error: expect.stringMatching(/takes no remote turn/) });
    expect(seen).toEqual([]);
  });

  it('a plugin starts one only on a responder of its own', async () => {
    const seen: TurnRequest[] = [];
    const turns = new ConversationTurns();
    turns.register({ id: 'assistant', servesRemote: true, respond: (request) => (seen.push(request), Promise.resolve({ text: 'ok' })) }, 'assistant');
    expect((await turns.runRemote('assistant', turn('t5'), recordingSink().sink, 'demo')).error).toContain('another plugin');
    expect((await turns.runRemote('assistant', turn('t6'), recordingSink().sink, 'assistant')).text).toBe('ok');
    expect(seen.map(({ turnId, remote }) => [turnId, remote])).toEqual([['t6', true]]);
  });

  it('admits nothing without a gate, and names what it left out', async () => {
    expect(await new ConversationTurns().admit([{ kind: 'file', path: 'a.md' }])).toEqual({ admitted: [], refused: [{ path: 'a.md', reason: 'no-vault' }] });
  });
});

describe("D-312: a turn in another plugin's conversation", () => {
  const inChat = (turnId: string): TurnRequest => ({ turnId, conversation: { id: 'chats/2026/12/a.md' }, text: 'Hi' });

  function owned(guests?: readonly string[]) {
    const seen: string[] = [];
    const turns = new ConversationTurns();
    const responder: ResponderImpl = { id: 'assistant', ...(guests === undefined ? {} : { guests }), respond: (request) => (seen.push(request.turnId), Promise.resolve({ text: 'ok' })) };
    turns.register(responder, 'assistant');
    return { turns, seen };
  }

  it('declines it as a typed result before the responder runs, and names who asked', async () => {
    const { turns, seen } = owned();
    const result = await turns.runDesk('assistant', inChat('foreign'), recordingSink().sink, 'tickets');
    expect(result).toMatchObject({ text: '', declined: 'foreign-conversation', error: expect.stringContaining('"tickets"') });
    expect(seen).toEqual([]);
  });

  it("takes the owner's, the base's and a new chat from anyone; a guest only of a responder that names it", async () => {
    const { turns, seen } = owned();
    await turns.runDesk('assistant', inChat('own'), recordingSink().sink, 'assistant');
    await turns.runDesk('assistant', inChat('base'), recordingSink().sink);
    await turns.runDesk('assistant', turn('new'), recordingSink().sink, 'tickets');
    expect(seen).toEqual(['own', 'base', 'new']);
    const guested = owned(['tickets']);
    expect((await guested.turns.runDesk('assistant', inChat('guest'), recordingSink().sink, 'tickets')).declined).toBeUndefined();
    expect((await guested.turns.runDesk('assistant', inChat('other'), recordingSink().sink, 'browser')).declined).toBe('foreign-conversation');
    expect(guested.seen).toEqual(['guest']);
  });

  it('judges no caller on a responder the base registered itself', async () => {
    const turns = new ConversationTurns();
    turns.register({ id: 'base.echo', respond: () => Promise.resolve({ text: 'ok' }) });
    expect(await turns.runDesk('base.echo', inChat('any'), recordingSink().sink, 'tickets')).toEqual({ text: 'ok' });
  });

  it("review of D-312 (L5): a Stop that came before a turn that never ran is not kept for a later turn of that id", async () => {
    const { turns, seen } = owned();
    const cancelledOf = async (turnId: string): Promise<boolean | undefined> => (await turns.runDesk('assistant', turn(turnId), recordingSink().sink)).cancelled;
    expect(turns.cancel('declined')).toBe(false);
    expect((await turns.runDesk('assistant', inChat('declined'), recordingSink().sink, 'tickets')).declined).toBe('foreign-conversation');
    expect(turns.cancel('unknown')).toBe(false);
    expect((await turns.run('nobody', turn('unknown'), recordingSink().sink)).error).toMatch(/no responder/);
    expect([await cancelledOf('declined'), await cancelledOf('unknown'), seen]).toEqual([undefined, undefined, ['declined', 'unknown']]);
  });
});

describe('D-314: a turn written into its conversation', () => {
  it('is never reported cancelled by a Stop that came after the write', async () => {
    const turns = new ConversationTurns();
    let written: () => void = () => undefined;
    turns.register({
      id: 'assistant',
      // The answer is in the note; the responder still writes what follows, and Stop lands meanwhile.
      respond: () => new Promise((resolve) => (written = () => resolve({ text: 'Answer.', conversationId: 'chats/a.md' }))),
    });
    const running = turns.run('assistant', turn('w1'), recordingSink().sink);
    await Promise.resolve();
    expect(turns.cancel('w1')).toBe(true);
    written();
    expect(await running).toEqual({ text: 'Answer.', conversationId: 'chats/a.md' });
  });
});
