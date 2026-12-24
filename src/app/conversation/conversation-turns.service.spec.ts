import { describe, expect, it } from 'vitest';
import { ConversationTurnsService, liveDocOf, withLiveNote, withLiveText, type ConversationTurnsBackend } from './conversation-turns.service';
import type { ConversationTarget, ConversationThread, TurnAttachment, TurnRequest, TurnResult } from '../../../shared/plugin-api/renderer';
import type { TurnSelectionFile, TurnSinkEvent } from '../../../shared/ipc-api';
import { documentBlock, selectionBlock } from '../../../shared/conversation';

const turn = (turnId: string, text = 'Hi'): TurnRequest => ({ turnId, conversation: { id: null }, text });
const empty: ConversationThread = { id: 's', title: 'Chat', messages: [] };

function fakeBackend() {
  const started: { responderId: string; turn: TurnRequest; caller?: string; end: (result: TurnResult) => void }[] = [];
  const cancelled: string[] = [];
  const admitted: (readonly TurnAttachment[])[] = [];
  let push: (event: TurnSinkEvent) => void = () => undefined;
  const backend: ConversationTurnsBackend = {
    conversationTurn: (responderId, request, caller) => new Promise((resolve) => started.push({ responderId, turn: request, ...(caller === undefined ? {} : { caller }), end: resolve })),
    conversationCancel: async (turnId) => (cancelled.push(turnId), true),
    // Main reads a file and leaves out one out of the vault; it refuses a selection of a closed folder (`private/`).
    conversationAdmit: async (attachments, selections: readonly TurnSelectionFile[] = []) => {
      admitted.push(attachments);
      const closed = selections.filter((one) => one.path.startsWith('private/')).map((one) => ({ path: one.path, reason: 'closed' as const }));
      return {
        ...(closed.length === 0 ? {} : { selections: closed }),
        admitted: attachments.flatMap((one) => (one.kind === 'file' && !one.path.startsWith('..') ? [{ kind: 'file' as const, path: one.path, text: 'from disk' }] : [])),
        refused: attachments.flatMap((one) => (one.kind === 'file' && one.path.startsWith('..') ? [{ path: one.path, reason: 'outside' as const }] : [])),
      };
    },
    onConversationSink: (listener) => {
      push = listener;
      return () => (push = () => undefined);
    },
  };
  return { backend, started, cancelled, admitted, push: (event: TurnSinkEvent) => push(event) };
}

const pia = (sent: string[]): ConversationTarget => ({
  id: 'tickets.mc',
  label: 'Pia',
  icon: 'rocket',
  thread: async () => empty,
  send: async (text) => (sent.push(text), { ...empty, messages: [{ id: 'a', role: 'agent', text: 'On it.' }] }),
  act: async () => empty,
  newThread: async () => empty,
});

describe('ConversationTurnsService (req-878)', () => {
  it("reads and sets the model menu of a named responder or of a target (req-880)", async () => {
    const service = new ConversationTurnsService();
    const chosen: unknown[] = [];
    service.register({
      id: 'assistant',
      label: 'Assistant',
      models: async (_conversation, options) => ({ options: [], selected: options?.fresh === true ? 'fresh' : 'kept' }),
      choose: async (_conversation, choice) => void chosen.push(choice),
    });
    const persona: ConversationTarget = { ...pia([]), models: () => ({ default: { label: 'opus' }, options: [], selected: null }), setModel: async (id) => void chosen.push(`target ${id}`) };
    expect((await service.models('assistant', { id: 'c.md' }, {}, [persona]))?.selected).toBe('kept');
    expect((await service.models('assistant', { id: 'c.md' }, { fresh: true }, [persona]))?.selected).toBe('fresh');
    expect((await service.models('tickets.mc', { id: null }, {}, [persona]))?.default).toEqual({ label: 'opus' });
    expect(await service.models('tickets.mc', { id: null }, {}, [pia([])])).toBeNull();
    expect(await service.models('nobody', { id: null }, {}, [])).toBeNull();
    await service.choose('assistant', { id: 'c.md' }, { model: 'qwen3' }, []);
    await service.choose('tickets.mc', { id: null }, { model: 'sonnet' }, [persona]);
    expect(chosen).toEqual([{ model: 'qwen3' }, 'target sonnet']);
    await expect(service.choose('nobody', { id: null }, { model: null }, [])).rejects.toThrow(/no model menu/);
  });

  it('lists the named responders, then every target no name took', () => {
    const service = new ConversationTurnsService();
    service.register({ id: 'assistant', label: 'Assistant', icon: 'sparkles' });
    expect(service.responders([pia([])]).map(({ id, label, icon }) => ({ id, label, icon }))).toEqual([
      { id: 'assistant', label: 'Assistant', icon: 'sparkles' },
      { id: 'tickets.mc', label: 'Pia', icon: 'rocket' },
    ]);
    service.register({ id: 'assistant', label: 'Again' })();
    expect(service.responders([])[0]?.label).toBe('Assistant');
  });

  it('runs a turn in main, streams its events to its sink only, and Stop names it to main', async () => {
    const service = new ConversationTurnsService();
    const fake = fakeBackend();
    service.useBackend(fake.backend);
    const seen: string[] = [];
    const handle = service.start('assistant', turn('t1'), { delta: (text) => seen.push(`t1 ${text}`), step: (step) => seen.push(`t1 ${step.name}`) }, { targets: [] });
    service.start('assistant', turn('t2'), { delta: (text) => seen.push(`t2 ${text}`) }, { targets: [] });
    fake.push({ turnId: 't1', kind: 'delta', text: 'Hel' });
    fake.push({ turnId: 't2', kind: 'delta', text: 'other' });
    fake.push({ turnId: 't1', kind: 'step', step: { phase: 'start', id: 'c', name: 'vault_read', argsJson: '{}' } });
    handle.cancel();
    expect(fake.cancelled).toEqual(['t1']);
    fake.started[0]!.end({ text: '', cancelled: true });
    expect(await handle.result).toEqual({ text: '', cancelled: true });
    fake.push({ turnId: 't1', kind: 'delta', text: 'late' });
    expect(seen).toEqual(['t1 Hel', 't2 other', 't1 vault_read']);
    expect(fake.started.map((entry) => entry.responderId)).toEqual(['assistant', 'assistant']);
  });

  it('req-962: says which chat note a turn in main was written into, never for a turn that wrote none', async () => {
    const service = new ConversationTurnsService();
    const fake = fakeBackend();
    service.useBackend(fake.backend);
    const landed: string[] = [];
    const off = service.onLanded((chat) => landed.push(chat));
    const ends: TurnResult[] = [{ text: 'a', conversationId: 'chats/a.md' }, { text: '', error: 'down' }, { text: 'b', conversationId: 'chats/b.md' }];
    for (const [index, end] of ends.entries()) {
      if (index === 2) {
        off();
      }
      const handle = service.start('assistant', turn(`t${index}`), {}, { targets: [] });
      fake.started[index]!.end(end);
      expect(await handle.result).toEqual(end);
    }
    expect(landed).toEqual(['chats/a.md']);
  });

  it('runs a turn on a target through its adapter, not in main', async () => {
    const service = new ConversationTurnsService();
    const fake = fakeBackend();
    service.useBackend(fake.backend);
    const sent: string[] = [];
    const result = await service.start('tickets.mc', turn('t3', 'Plan it'), {}, { targets: [pia(sent)] }).result;
    expect(sent).toEqual(['Plan it']);
    expect(result.text).toBe('On it.');
    expect(fake.started).toEqual([]);
  });

  it("review of req-944: a target's turn carries only what main admitted, as main read it; a window's turn is never remote", async () => {
    const service = new ConversationTurnsService();
    const fake = fakeBackend();
    service.useBackend(fake.backend);
    const options: unknown[] = [];
    const target: ConversationTarget = { ...pia([]), send: async (_text, sent) => (options.push(sent), empty) };
    const request: TurnRequest = { ...turn('t4'), remote: true, attachments: [{ kind: 'file', path: 'a.md', text: 'forged' }, { kind: 'file', path: '../x.md', text: 'forged' }] };
    const result = await service.start('tickets.mc', request, {}, { targets: [target] }).result;
    expect(fake.admitted).toHaveLength(1);
    // Milestone 857's later change (B3): what main left out rides back on the result, for the composer to say.
    expect(result.refused).toEqual([{ path: '../x.md', reason: 'outside' }]);
    expect(options).toEqual([{ context: 'ATTACHED FILE a.md — read-only reference.\nfrom disk', conversation: request.conversation }]);
    service.start('assistant', { ...turn('t5'), remote: true }, {}, { targets: [] });
    expect(fake.started[0]?.turn).toEqual(turn('t5'));
  });

  it("D-312: a plugin's turn in main names that plugin for main to judge; the base's names none", () => {
    const service = new ConversationTurnsService();
    const fake = fakeBackend();
    service.useBackend(fake.backend);
    service.start('assistant', turn('p1'), {}, { targets: [], caller: 'tickets' });
    service.start('assistant', turn('b1'), {}, { targets: [] });
    expect(fake.started.map(({ turn: { turnId }, caller }) => ({ turnId, caller }))).toEqual([{ turnId: 'p1', caller: 'tickets' }, { turnId: 'b1', caller: undefined }]);
  });

  it("review of D-312: another plugin's turn into an existing conversation of a target is declined unless it is a guest", async () => {
    const service = new ConversationTurnsService();
    service.useBackend(fakeBackend().backend);
    const sent: string[] = [];
    const ownerOf = (id: string): string | null => (id === 'tickets.mc' ? 'tickets' : null);
    const inThread = { ...turn('g1', 'Hi'), conversation: { id: 's' } };
    const foreign = await service.start('tickets.mc', inThread, {}, { targets: [pia(sent)], caller: 'mycorp', ownerOf }).result;
    expect([foreign.declined, sent]).toEqual(['foreign-conversation', []]);
    // Its owner, the base, a new conversation and a named guest are taken.
    await service.start('tickets.mc', inThread, {}, { targets: [pia(sent)], caller: 'tickets', ownerOf }).result;
    await service.start('tickets.mc', inThread, {}, { targets: [pia(sent)], ownerOf }).result;
    await service.start('tickets.mc', turn('g2', 'New'), {}, { targets: [pia(sent)], caller: 'mycorp', ownerOf }).result;
    await service.start('tickets.mc', inThread, {}, { targets: [{ ...pia(sent), guests: ['mycorp'] }], caller: 'mycorp', ownerOf }).result;
    expect(sent).toEqual(['Hi', 'Hi', 'New', 'Hi']);
  });
});

describe("a tab's text as the editor holds it (milestone 857's second later change)", () => {
  const live = (path: string) =>
    path === 'notes/dirty.md'
      ? { buffer: 'unsaved', dirty: true, unsaved: false }
      : path === 'notes/clean.md'
        ? { buffer: 'saved', dirty: false, unsaved: false }
        : path === 'Untitled 1' || path === 'untitled.md'
          ? { buffer: 'draft', dirty: true, unsaved: true }
          : null;

  it('turns a dirty open file into its tab text, bound to its path; drops a text a plugin put on any attachment', () => {
    expect(
      withLiveText(
        [
          { kind: 'file', path: 'notes/dirty.md', text: 'forged' },
          { kind: 'file', path: 'notes/clean.md' },
          { kind: 'scratch', path: 'Untitled 1', snapshot: '.drafts/u.md', text: 'forged' },
          { kind: 'scratch', path: 'Untitled 2', snapshot: '.drafts/v.md', text: 'forged' },
          { kind: 'image', path: 'p.png' },
        ],
        live,
      ),
    ).toEqual([
      { kind: 'scratch', path: 'notes/dirty.md', text: 'unsaved', edited: true },
      { kind: 'file', path: 'notes/clean.md' },
      { kind: 'scratch', path: 'Untitled 1', snapshot: '.drafts/u.md', text: 'draft', unsaved: true },
      { kind: 'scratch', path: 'Untitled 2', snapshot: '.drafts/v.md' },
      { kind: 'image', path: 'p.png' },
    ]);
  });

  it("third later change: an unsaved tab keeps its identity — a plugin cannot claim it, a label that names a file does not make it one", () => {
    expect(withLiveText([{ kind: 'scratch', path: 'notes/clean.md', unsaved: true }, { kind: 'file', path: 'untitled.md' }], live)).toEqual([
      { kind: 'scratch', path: 'notes/clean.md', text: 'saved' },
      { kind: 'file', path: 'untitled.md' },
    ]);
  });

  it("third later change: only a doc of the turn's vault, or an unsaved tab, gives its text — never another vault's doc of the same path", () => {
    const doc = (vaultId: string | null) => ({ vaultId, kind: 'text', bufferContent: 'X unsaved', savedContent: 'X saved' });
    expect(liveDocOf(doc('vault-x'), 'vault-y')).toBeNull();
    expect(liveDocOf(doc('vault-y'), 'vault-y')).toEqual({ buffer: 'X unsaved', dirty: true, unsaved: false });
    expect(liveDocOf(doc(null), 'vault-y')).toEqual({ buffer: 'X unsaved', dirty: true, unsaved: true });
    expect(liveDocOf({ ...doc('vault-y'), kind: 'pdf' }, 'vault-y')).toBeNull();
    expect(liveDocOf(doc('vault-x'), null)).toBeNull();
    // SDK 1.179: a read-only claimed file's tab gives no text to any turn, from any host.
    expect(liveDocOf({ ...doc(null), readOnly: true }, 'vault-y')).toBeNull();
  });

  it("review of 95f3e3f18: the note's text is the editor's tab of its vault, bound here; a plugin's text is dropped", () => {
    const asked: string[] = [];
    const byVault = (path: string, vaultId?: string) => (asked.push(`${vaultId ?? '-'}:${path}`), vaultId === 'v2' && path === 'notes/a.md' ? { buffer: 'v2 live', dirty: true, unsaved: false } : null);
    expect(withLiveNote({ path: 'notes/a.md', vaultId: 'v2', text: 'forged' }, byVault)).toEqual({ path: 'notes/a.md', vaultId: 'v2', text: 'v2 live', edited: true });
    expect(withLiveNote({ path: 'notes/a.md', vaultId: 'v1', text: 'forged', edited: true }, byVault)).toEqual({ path: 'notes/a.md', vaultId: 'v1' });
    expect(asked).toEqual(['v2:notes/a.md', 'v1:notes/a.md']);
  });

  it('third later change: Stop pressed while main admits the attachments sends nothing to the target', async () => {
    const service = new ConversationTurnsService();
    const fake = fakeBackend();
    let admitted: (value: { admitted: TurnAttachment[]; refused: [] }) => void = () => undefined;
    fake.backend.conversationAdmit = () => new Promise((resolve) => (admitted = resolve));
    service.useBackend(fake.backend);
    const sent: string[] = [];
    const handle = service.start('tickets.mc', { ...turn('t11'), attachments: [{ kind: 'file', path: 'a.md' }] }, {}, { targets: [pia(sent)] });
    handle.cancel();
    admitted({ admitted: [{ kind: 'file', path: 'a.md', text: 'x' }], refused: [] });
    expect(await handle.result).toEqual({ text: '', cancelled: true });
    expect(sent).toEqual([]);
  });

  it('a turn in main carries the live text; a target turn whose admit fails says the files were not checked', async () => {
    const service = new ConversationTurnsService();
    const fake = fakeBackend();
    fake.backend.conversationAdmit = () => Promise.reject(new Error('main gone'));
    service.useBackend(fake.backend);
    service.useLiveDocuments(live);
    service.start('assistant', { ...turn('t9'), attachments: [{ kind: 'file', path: 'notes/dirty.md' }] }, {}, { targets: [] });
    expect(fake.started[0]?.turn.attachments).toEqual([{ kind: 'scratch', path: 'notes/dirty.md', text: 'unsaved', edited: true }]);
    const target: ConversationTarget = { ...pia([]), send: async () => empty };
    const warn = console.warn;
    console.warn = () => undefined;
    const result = await service.start('tickets.mc', { ...turn('t10'), attachments: [{ kind: 'file', path: 'a.md' }] }, {}, { targets: [target] }).result;
    console.warn = warn;
    expect(result.refused).toEqual([{ path: 'a.md', reason: 'unchecked' }]);
  });

  it('milestone 937: a selection of a file rides a target only when main admits it as that file', async () => {
    const service = new ConversationTurnsService();
    const fake = fakeBackend();
    service.useBackend(fake.backend);
    const sent: string[] = [];
    const target: ConversationTarget = { ...pia([]), send: async (text, options) => (sent.push(`${text}\n${options?.context ?? ''}`), empty) };
    const blocks = [selectionBlock('CANARY-SELECTION-4e2a', 'private/p.md'), selectionBlock('an open passage', 'open/a.md'), selectionBlock('a passage of no file', null)];
    const result = await service.start('tickets.mc', { ...turn('t12'), blocks }, {}, { targets: [target] }).result;
    expect(sent.join('\n')).not.toContain('CANARY-SELECTION-4e2a');
    expect(sent.join('\n')).toContain('an open passage');
    expect(sent.join('\n')).toContain('a passage of no file');
    expect(result.refused).toEqual([{ path: 'private/p.md', reason: 'closed' }]);
  });

  it('M1: a selection carries its vault to main, so main judges it where it lies', async () => {
    const service = new ConversationTurnsService();
    const fake = fakeBackend();
    const asked: TurnSelectionFile[][] = [];
    const admit = fake.backend.conversationAdmit;
    fake.backend.conversationAdmit = (attachments, selections = []) => (asked.push([...selections]), admit(attachments, selections));
    service.useBackend(fake.backend);
    const target: ConversationTarget = { ...pia([]), send: async () => empty };
    const blocks = [selectionBlock('one', 'open/a.md', 'v2'), selectionBlock('two', 'open/b.md')];
    await service.start('tickets.mc', { ...turn('t13'), blocks }, {}, { targets: [target] }).result;
    expect(asked).toEqual([[{ path: 'open/a.md', vaultId: 'v2' }, { path: 'open/b.md' }]]);
  });

  it('M3 (round 4): a never-saved tab’s selection tells main so; nothing else claims it', async () => {
    const service = new ConversationTurnsService();
    const fake = fakeBackend();
    const asked: TurnSelectionFile[][] = [];
    const admit = fake.backend.conversationAdmit;
    fake.backend.conversationAdmit = (attachments, selections = []) => (asked.push([...selections]), admit(attachments, selections));
    service.useBackend(fake.backend);
    const target: ConversationTarget = { ...pia([]), send: async () => empty };
    const blocks = [selectionBlock('one', 'Untitled 1', null, true), selectionBlock('two', 'open/a.md', 'v1', true)];
    await service.start('tickets.mc', { ...turn('t14'), blocks }, {}, { targets: [target] }).result;
    expect(asked).toEqual([[{ path: 'Untitled 1', unsaved: true }, { path: 'open/a.md', vaultId: 'v1' }]]);
  });

  it('the name of the open document rides a target only when main admits that file, by its key', async () => {
    const service = new ConversationTurnsService();
    const fake = fakeBackend();
    const asked: TurnSelectionFile[][] = [];
    const admit = fake.backend.conversationAdmit;
    fake.backend.conversationAdmit = (attachments, selections = []) => (asked.push([...selections]), admit(attachments, selections));
    service.useBackend(fake.backend);
    const seen: string[] = [];
    const target: ConversationTarget = { ...pia([]), send: async (_text, options) => (seen.push(options?.context ?? ''), empty) };
    const ask = (key: string) => service.start('tickets.mc', { ...turn(key), blocks: [documentBlock(key)] }, {}, { targets: [target] }).result;
    expect((await ask('v2::private/health.md')).refused).toEqual([{ path: 'private/health.md', reason: 'closed' }]);
    await ask('v2::open/a.md');
    await ask('external://C:/x.md');
    await ask('untitled.md');
    expect(seen.map((text) => text.split(' — ')[0])).toEqual(['', 'OPEN DOCUMENT v2:open/a.md', 'OPEN DOCUMENT C:/x.md', 'OPEN DOCUMENT untitled.md']);
    expect(asked).toEqual([
      [{ path: 'private/health.md', vaultId: 'v2', named: true }],
      [{ path: 'open/a.md', vaultId: 'v2', named: true }],
      [{ path: 'C:/x.md', named: true }],
      [{ path: 'untitled.md', named: true, unsaved: true }],
    ]);
  });

  it("a plugin's block about a file rides only where a reader without the flag may read that file", async () => {
    const service = new ConversationTurnsService();
    const fake = fakeBackend();
    const readers: (string | undefined)[] = [];
    const admit = fake.backend.conversationAdmit;
    fake.backend.conversationAdmit = (attachments, selections, targetId) => (attachments.length > 0 && readers.push(targetId), admit(attachments, selections));
    service.useBackend(fake.backend);
    const seen: string[] = [];
    const target: ConversationTarget = { ...pia([]), send: async (_text, options) => (seen.push(options?.context ?? ''), empty) };
    const chats = (path: string) => ({ source: 'assistant.document-chats', text: `CHATS ${path}`, subject: { path } });
    const result = await service.start('tickets.mc', { ...turn('t20'), blocks: [chats('chats/a.md'), chats('../closed.md')] }, {}, { targets: [target] }).result;
    expect(seen).toEqual(['CHATS chats/a.md']);
    expect(result.refused).toBeUndefined();
    expect(readers).toEqual([undefined, undefined]);
  });
});
