import { describe, expect, it } from 'vitest';
import { askTurnParts, createAssistantTurns, TURN_ABORTED } from './assistant-turns';
import type { DreyPluginApi, TurnRequest, TurnResult, TurnSink } from '../../../shared/plugin-api/renderer';
import type { AskRequest } from '../shared/ask';
import { askFromTurn } from '../shared/ask-turn';
import { afterWriteLine } from '../../../shared/conversation';

const ask = (question: string, chatPath: string | null = null): AskRequest => ({ question, note: null, extraFiles: [], images: [], chatPath, noteKey: null, vaultIds: [], web: true });

/** The base's `startTurn`, held open until the spec ends it. */
function fakeBase() {
  const started: { responderId: string; turn: TurnRequest; sink: Partial<TurnSink>; end: (result: TurnResult) => void }[] = [];
  const cancelled: string[] = [];
  const llmCancelled: string[] = [];
  const strict: boolean[] = [];
  const registry = { broken: false };
  const api = {
    conversations: {
      turnVaults: (options?: { strict?: boolean }) => {
        strict.push(options?.strict === true);
        return registry.broken ? Promise.reject(new Error('The list of folders could not be read: down')) : Promise.resolve(['v1', 'v2']);
      },
      startTurn: (responderId: string, turn: TurnRequest, sink: Partial<TurnSink> = {}) => {
        let end: (result: TurnResult) => void = () => undefined;
        const result = new Promise<TurnResult>((resolve) => (end = resolve));
        started.push({ responderId, turn, sink, end });
        return { result, cancel: () => cancelled.push(turn.turnId) };
      },
    },
    llm: {
      cancelTask: async (taskId: string) => {
        llmCancelled.push(taskId);
        return false;
      },
    },
  } as unknown as Pick<DreyPluginApi, 'conversations' | 'llm'>;
  return { api, started, cancelled, llmCancelled, strict, registry };
}

describe('the Assistant\'s asks as turns of the base (req-878)', () => {
  it('starts a turn on the responder `assistant` from the ask — base fields and its own blocks, no extra — and answers the engine\'s result', async () => {
    const base = fakeBase();
    const turns = createAssistantTurns(base.api);
    const running = turns.ask(ask('What is due?', 'chats/a.md'), 'task-1');
    await Promise.resolve();
    await Promise.resolve();
    const [started] = base.started;
    expect(started!.responderId).toBe('assistant');
    expect(started!.turn).toMatchObject({ turnId: 'task-1', conversation: { id: 'chats/a.md' }, text: 'What is due?', web: true });
    expect(started!.turn).not.toHaveProperty('extra');
    expect(started!.turn.vaults).toEqual(['v1', 'v2']);
    expect(started!.turn.blocks).toEqual([{ source: 'assistant.ask', text: '', data: { noteKey: null } }]);
    const detail = { chatPath: 'chats/a.md', outcome: { kind: 'answer', text: 'Two.' } };
    started!.end({ text: 'Two.', detail });
    expect(await running).toEqual(detail);
  });

  it("milestone 857's later change: names each file for main to read — a tab's text as its snapshot — and hands back what was left out", async () => {
    const base = fakeBase();
    const turns = createAssistantTurns(base.api);
    const request: AskRequest = {
      ...ask('Compare'),
      extraFiles: [
        { path: 'notes/a.md', body: 'disk text' },
        { path: '.drafts/assistant/v1-b.md', body: 'unsaved', snapshotOf: 'notes/b.md' },
      ],
    };
    const running = turns.ask(request, 'task-9');
    await Promise.resolve();
    await Promise.resolve();
    expect(base.started[0]!.turn.attachments).toEqual([
      { kind: 'file', path: 'notes/a.md' },
      { kind: 'scratch', path: 'notes/b.md', snapshot: '.drafts/assistant/v1-b.md' },
    ]);
    const detail = { chatPath: 'chats/a.md', outcome: { kind: 'answer', text: 'Ok.' } };
    base.started[0]!.end({ text: 'Ok.', detail, refused: [{ path: '.env', reason: 'secret' }] });
    expect(await running).toEqual({ ...detail, refused: [{ path: '.env', reason: 'secret' }] });
  });

  it('Stop is the turn\'s cancel; a stopped turn rejects as aborted, a failed one with its error', async () => {
    const base = fakeBase();
    const turns = createAssistantTurns(base.api);
    const stopped = turns.ask(ask('Hi'), 'task-3');
    await Promise.resolve();
    await Promise.resolve();
    await turns.cancel('task-3');
    expect(base.cancelled).toEqual(['task-3']);
    base.started[0]!.end({ text: '', cancelled: true });
    await expect(stopped).rejects.toThrow(TURN_ABORTED);
    const failed = turns.ask(ask('Hi'), 'task-4');
    await Promise.resolve();
    await Promise.resolve();
    base.started[1]!.end({ text: '', error: 'No model is selected.' });
    await expect(failed).rejects.toThrow('No model is selected.');
  });

  it("D-314's review (L2): a written turn stands — its lost detail, a late Stop and an error after the write ride as afterWrite", async () => {
    const base = fakeBase();
    const turns = createAssistantTurns(base.api);
    const lost = turns.ask(ask('Hi', 'chats/a.md'), 'task-w1');
    await Promise.resolve();
    await Promise.resolve();
    // Main could not send the detail across: the chat and the text stand in for it, no TypeError for the caller.
    base.started[0]!.end({ text: 'Answer.', conversationId: 'chats/a.md', afterWrite: [{ step: 'detail' }] });
    const landed = await lost;
    expect(landed).toEqual({ chatPath: 'chats/a.md', outcome: { kind: 'answer', text: 'Answer.' }, held: true, afterWrite: [{ step: 'detail' }] });
    // D-314's second review: an edit's proposal went with the detail — the line names that step (its words say it
    // was not added; `shared/conversation/after-write-line.spec.ts`).
    expect(afterWriteLine(landed.afterWrite, (key, params) => `${key}${params?.['reason'] === undefined ? '' : `(${params['reason']})`}`)).toBe(
      'conversation.model.after_write(conversation.after_write.detail)',
    );
    const late = turns.ask(ask('Hi', 'chats/a.md'), 'task-w2');
    await Promise.resolve();
    await Promise.resolve();
    const detail = { chatPath: 'chats/a.md', outcome: { kind: 'answer', text: 'Two.' } };
    base.started[1]!.end({ text: 'Two.', conversationId: 'chats/a.md', detail, cancelled: true, error: 'gone' });
    expect(await late).toEqual({ ...detail, afterWrite: [{ step: 'other', reason: 'gone' }] });
  });

  it('cancels a generation it did not start through the generation\'s own cancel', async () => {
    const base = fakeBase();
    await createAssistantTurns(base.api).cancel('elsewhere');
    expect(base.llmCancelled).toEqual(['elsewhere']);
    expect(base.cancelled).toEqual([]);
  });

  it('the turn reaches every vault of the workspace in front (D-251; no Vault chip, owner 2026-12-20); Stop while they are resolved sends nothing', async () => {
    const base = fakeBase();
    const turns = createAssistantTurns(base.api);
    const running = turns.ask({ ...ask('Hi'), note: { path: 'n.md', body: 'live' } }, 'task-5');
    await Promise.resolve();
    await Promise.resolve();
    expect(base.started[0]!.turn.vaults).toEqual(['v1', 'v2']);
    // Review of 95f3e3f18: the note by its path and vault only — the base binds the editor's text, main decides it.
    expect(base.started[0]!.turn.note).toEqual({ path: 'n.md' });
    expect(base.strict).toEqual([true]);
    base.started[0]!.end({ text: '', cancelled: true });
    await expect(running).rejects.toThrow(TURN_ABORTED);
    const stopped = turns.ask(ask('Hi'), 'task-6');
    await turns.cancel('task-6');
    await expect(stopped).rejects.toThrow(TURN_ABORTED);
    expect(base.started).toHaveLength(1);
  });

  it('review of 95f3e3f18: from the renderer\'s ask to the ask main builds — the selection, the note and the own fields arrive', async () => {
    const base = fakeBase();
    const turns = createAssistantTurns(base.api);
    const sent: AskRequest = { ...ask('Shorter?', 'chats/a.md'), note: { path: 'notes/a.md', body: 'window text', vaultId: 'v1' }, noteKey: 'v1::notes/a.md', selection: 'the passage', answers: [{ q: 'Which?', ticks: [1] }] };
    void turns.ask(sent, 'task-7');
    await Promise.resolve();
    await Promise.resolve();
    // What crosses the IPC, then main: the note as the gate admitted it (its own text, read or the editor's).
    const crossed = JSON.parse(JSON.stringify(base.started[0]!.turn)) as TurnRequest;
    const admitted: TurnRequest = { ...crossed, note: { ...crossed.note!, text: 'main read' } };
    const request = askFromTurn(admitted);
    expect(request.selection).toBe('the passage');
    expect(request.note).toEqual({ path: 'notes/a.md', body: 'main read', vaultId: 'v1' });
    expect(request).toMatchObject({ noteKey: 'v1::notes/a.md', answers: [{ q: 'Which?', ticks: [1] }], chatPath: 'chats/a.md' });
  });

  it("858's third later change: with the note chip off, the selection still names its file and vault for main to judge", async () => {
    const base = fakeBase();
    const turns = createAssistantTurns(base.api);
    void turns.ask({ ...ask('What?'), selection: 'the passage', selectionIn: { path: 'closed/c.md', vaultId: 'v1' } }, 'task-9');
    void turns.ask({ ...ask('What?'), note: { path: 'notes/a.md', body: 'x', vaultId: 'v2' }, selection: 'the passage' }, 'task-10');
    await Promise.resolve();
    await Promise.resolve();
    const selectionOf = (index: number) => base.started[index]!.turn.blocks?.find((block) => block.source === 'base.selection')?.subject;
    expect(base.started[0]!.turn.note).toBeUndefined();
    expect(selectionOf(0)).toEqual({ path: 'closed/c.md', vaultId: 'v1', text: 'the passage' });
    // Without the tab named, the note's file is the selection's.
    expect(selectionOf(1)).toEqual({ path: 'notes/a.md', vaultId: 'v2', text: 'the passage' });
  });

  it('review of private-connections (minor): an unreadable vault registry no longer fails the ask — it goes without vault tools, and says so once', async () => {
    const base = fakeBase();
    const turns = createAssistantTurns(base.api);
    base.registry.broken = true;
    void turns.ask(ask('Hi'), 'task-8');
    await Promise.resolve();
    await Promise.resolve();
    expect(base.started).toHaveLength(1);
    expect(base.started[0]!.turn.vaults).toEqual([]);
    const said = await askTurnParts(base.api, ask('Hi'));
    expect(said.parts.vaults).toEqual([]);
    expect(said.vaultsUnread).toBe(true);
    base.registry.broken = false;
    expect(await askTurnParts(base.api, ask('Hi'))).toMatchObject({ parts: { vaults: ['v1', 'v2'] }, vaultsUnread: false });
  });

  it('review of 95f3e3f18: a Stop of an ask that never comes is not kept forever', async () => {
    const base = fakeBase();
    const turns = createAssistantTurns(base.api);
    for (let index = 0; index < 40; index += 1) {
      await turns.cancel(`gone-${index}`);
    }
    void turns.ask(ask('Hi'), 'gone-0');
    await Promise.resolve();
    await Promise.resolve();
    expect(base.started.map((one) => one.turn.turnId)).toEqual(['gone-0']);
  });
});
