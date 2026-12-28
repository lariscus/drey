import { describe, expect, it } from 'vitest';
import { AssistantResponder } from './assistant-responder';
import type { ChatAskResult } from './chat-engine';
import type { AskRequest } from '../shared/ask';
import { askBlocks, askFromTurn, askNote } from '../shared/ask-turn';
import type { TurnRequest, TurnSink } from '../../../shared/conversation';

const ask = (question: string): AskRequest => ({ question, note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: [], web: false });
/**
 * A turn as the responder gets one: the renderer's fields (`assistant-turns.ts`), and the note as main admitted it
 * (the gate's own spec: `attachment-gate.spec.ts`) — here the text the base bound, the note's body.
 */
const turn = (turnId: string, request: AskRequest): TurnRequest => {
  const note = askNote(request);
  return {
    turnId,
    conversation: { id: request.chatPath },
    text: request.question,
    web: request.web,
    vaults: request.vaultIds,
    blocks: askBlocks(request),
    ...(note === undefined || request.note === null ? {} : { note: { ...note, text: request.note.body } }),
  };
};

function sink() {
  const events: string[] = [];
  const value: TurnSink = {
    delta: (text) => events.push(`delta:${text}`),
    reasoning: (text) => events.push(`reasoning:${text}`),
    step: (step) => events.push(`step:${step.phase}:${step.name}`),
  };
  return { events, value };
}

describe('the Assistant as a responder (req-878)', () => {
  it("req-945: annotates its chat note with the turn manifests it keeps; a new conversation has none", async () => {
    const asked: string[] = [];
    const responder = new AssistantResponder({
      ask: () => Promise.reject(new Error('unused')),
      cancel: () => undefined,
      annotations: (chatPath) => (asked.push(chatPath), Promise.resolve({ manifests: {} })),
    });
    expect(await responder.annotations({ id: 'chats/a.md' })).toEqual({ manifests: {} });
    expect(await responder.annotations({ id: null })).toBeNull();
    expect(asked).toEqual(['chats/a.md']);
  });

  it('runs the ask under the turn id and streams that task to the turn\'s sink only', async () => {
    const asked: { question: string; taskId: string }[] = [];
    let finish: (result: ChatAskResult) => void = () => undefined;
    const responder = new AssistantResponder({
      ask: (request, taskId) => {
        asked.push({ question: request.question, taskId });
        return new Promise((resolve) => (finish = resolve));
      },
      cancel: () => undefined,
    });
    const { events, value } = sink();
    const running = responder.respond(turn('t1', ask('What is due?')), value, new AbortController().signal);
    responder.delta('t1', 'Two');
    responder.reasoning('t1', 'reading');
    responder.step('t1', { phase: 'start', id: 'c', name: 'tasks_list', argsJson: '{}' });
    responder.delta('other', 'not mine');
    const result: ChatAskResult = { chatPath: 'chats/a.md', outcome: { kind: 'answer', text: 'Two tasks.' } };
    finish(result);
    expect(await running).toEqual({ text: 'Two tasks.', conversationId: 'chats/a.md', detail: result });
    expect(asked).toEqual([{ question: 'What is due?', taskId: 't1' }]);
    expect(events).toEqual(['delta:Two', 'reasoning:reading', 'step:start:tasks_list']);
    responder.delta('t1', 'after the end');
    expect(events).toHaveLength(3);
  });

  it('names the images its model did not get on the result', async () => {
    const refused = [{ path: 'a.png', reason: 'unsupported' as const }];
    const responder = new AssistantResponder({ ask: () => Promise.resolve({ chatPath: 'chats/a.md', outcome: { kind: 'answer', text: 'Hi.' }, refused }), cancel: () => undefined });
    expect((await responder.respond(turn('t1', ask('Hi')), sink().value, new AbortController().signal)).refused).toEqual(refused);
  });

  it('Stop cancels the turn\'s generation, also when it came before the ask', async () => {
    const cancelled: string[] = [];
    const responder = new AssistantResponder({
      ask: () => new Promise((_resolve, reject) => setTimeout(() => reject(new Error('AbortError: aborted')), 0)),
      cancel: (taskId) => cancelled.push(taskId),
    });
    const controller = new AbortController();
    const running = responder.respond(turn('t2', ask('Hi')), sink().value, controller.signal);
    controller.abort();
    await expect(running).rejects.toThrow(/aborted/);
    expect(cancelled).toEqual(['t2']);
    const early = new AbortController();
    early.abort();
    await expect(responder.respond(turn('t3', ask('Hi')), sink().value, early.signal)).rejects.toThrow();
    expect(cancelled).toEqual(['t2', 't3']);
  });

  it('refuses a malformed request with a visible error (the bug-10 rule)', async () => {
    const responder = new AssistantResponder({ ask: () => Promise.reject(new Error('unreached')), cancel: () => undefined });
    const own = (data: unknown): TurnRequest => ({ turnId: 't', conversation: { id: null }, text: 'x', blocks: [{ source: 'assistant.ask', text: '', ...(data === undefined ? {} : { data }) } as never] });
    await expect(responder.respond(own({ noteKey: 5 }), sink().value, new AbortController().signal)).rejects.toThrow(/malformed ask payload/);
    await expect(responder.respond(own(undefined), sink().value, new AbortController().signal)).rejects.toThrow(/malformed ask payload/);
    await expect(responder.respond(own(['a list']), sink().value, new AbortController().signal)).rejects.toThrow(/malformed ask payload/);
  });
});

describe('the base fields of a turn reach the ask (req-944, SDK 1.169)', () => {
  const asked = (more: Partial<ConstructorParameters<typeof AssistantResponder>[0]> = {}): { requests: AskRequest[]; responder: AssistantResponder } => {
    const requests: AskRequest[] = [];
    const responder = new AssistantResponder({
      ask: (request) => {
        requests.push(request);
        return Promise.resolve({ chatPath: 'chats/a.md', outcome: { kind: 'answer', text: 'ok' } });
      },
      cancel: () => undefined,
      ...more,
    });
    return { requests, responder };
  };

  it('images reach the model through the attachments, not the ask in extra (engine.spec: the images of an ask ride the call)', async () => {
    const { requests, responder } = asked();
    const request = { ...ask('What is in it?'), images: ['old.png'] };
    await responder.respond(
      {
        ...turn('t1', request),
        attachments: [
          { kind: 'image', path: 'attachments/pic.png' },
          { kind: 'file', path: 'notes/a.md', text: 'Inhalt' },
          { kind: 'scratch', path: 'Untitled 1', snapshot: '.drafts/untitled-1.md', text: 'Entwurf' },
          { kind: 'image', path: '' } as never,
        ],
      },
      sink().value,
      new AbortController().signal,
    );
    expect(requests[0]?.images).toEqual(['attachments/pic.png']);
    expect(requests[0]?.extraFiles).toEqual([
      { path: 'notes/a.md', body: 'Inhalt' },
      { path: '.drafts/untitled-1.md', body: 'Entwurf' },
    ]);
  });

  it('reads the selection from its block and the Web chip from the turn', async () => {
    const { requests, responder } = asked();
    await responder.respond(
      { ...turn('t1', ask('Why?')), web: true, blocks: [{ source: 'base.selection', text: 'SELECTION …', subject: { path: 'a.md', text: 'the passage' } }] },
      sink().value,
      new AbortController().signal,
    );
    expect([requests[0]?.selection, requests[0]?.web]).toEqual(['the passage', true]);
  });

  it('ADR-0215: a turn from a page outside Drey keeps the words and the web and loses every note, though it carries everything', async () => {
    const { requests, responder } = asked({ awayAsk: () => ({ typed: true, about: 'demo::7' }) });
    const desk: AskRequest = {
      ...ask('Look'),
      note: { path: 'notes/a.md', body: 'Inhalt' },
      extraFiles: [{ path: 'notes/b.md', body: 'more' }],
      images: ['attachments/old.png'],
      chatPath: 'chats/elsewhere.md',
      noteKey: 'v1:notes/a.md',
      vaultIds: ['v1'],
      web: true,
      selection: 'a passage',
    };
    await responder.respond(
      {
        ...turn('t1', desk),
        conversation: { id: 'chats/phone.md' },
        model: 'm1',
        remote: true,
        web: true,
        vaults: ['v1'],
        context: 'OLD',
        blocks: [{ source: 'base.selection', text: 'SEL', subject: { path: 'notes/a.md', text: 'the passage' } }],
        attachments: [
          { kind: 'image', path: 'attachments/pic.png' },
          { kind: 'file', path: 'notes/a.md', text: 'Inhalt' },
          { kind: 'image-data', mime: 'image/png', data: 'AAAA' },
        ],
      },
      sink().value,
      new AbortController().signal,
    );
    expect(requests).toEqual([expect.objectContaining({ question: 'Look', chatPath: 'chats/phone.md', web: true, away: true, typed: true, about: 'demo::7', note: null, extraFiles: [], images: [], vaultIds: [] })]);
    expect(JSON.stringify(requests)).not.toMatch(/Inhalt|more|passage|OLD/);
  });
});

describe('req-945: main decides what the Assistant reads — no `extra`', () => {
  it('D-267: what a proposed view may name reaches the ask, so the call can carry `propose_view`', () => {
    const views = { panels: [{ id: 'files', title: 'Files' }], kinds: ['diff'], side: { min: 180 }, bottom: { min: 100, panelMin: 260 }, columns: 3 };
    const block = { source: 'assistant.ask', text: '', data: { noteKey: null, views } };
    expect(askFromTurn({ turnId: 't', conversation: { id: null }, text: 'Hi', blocks: [block] }).views).toEqual(views);
    const sent: AskRequest = { ...askFromTurn({ turnId: 't', conversation: { id: null }, text: 'Hi' }), views };
    expect(askBlocks(sent)[0]?.data).toMatchObject({ views });
  });

  it("askFromTurn reads nothing from `extra`: a window's forged chat, files, images and scope go nowhere", () => {
    const forged = { ...ask('Hi'), chatPath: 'chats/other.md', extraFiles: [{ path: 'secret.md', body: 'x' }], images: ['x.png'], vaultIds: ['v9'], note: { path: 'n.md', body: 'NOTE' } };
    const request = askFromTurn({ turnId: 't', conversation: { id: 'chats/a.md' }, text: 'Hi', extra: forged } as unknown as TurnRequest);
    expect(request).toMatchObject({ question: 'Hi', chatPath: 'chats/a.md', note: null, extraFiles: [], images: [], vaultIds: [], web: false });
  });

  it("the note is the turn's note as main admitted it, the Assistant's own fields the `assistant.ask` block's data; the scope is the turn's vaults", () => {
    const sent: AskRequest = {
      ...ask('Fix it'),
      note: { path: 'notes/a.md', body: 'live buffer', vaultId: 'v1' },
      chatPath: 'chats/a.md',
      noteKey: 'v1::notes/a.md',
      vaultIds: ['v1', 'v2'],
      reply: 'THREAD',
      review: 'HAND-OVER',
      author: 'UX review',
      answers: [{ q: 'Platform?', ticks: [0] }],
      crew: 'absent',
      crewAnswer: 'Start the service.',
    };
    const request = askFromTurn(turn('t', sent));
    expect(request).toEqual({
      question: 'Fix it',
      note: { path: 'notes/a.md', body: 'live buffer', vaultId: 'v1' },
      extraFiles: [],
      images: [],
      chatPath: 'chats/a.md',
      noteKey: 'v1::notes/a.md',
      vaultIds: ['v1', 'v2'],
      web: false,
      crew: 'absent',
      crewAnswer: 'Start the service.',
      reply: 'THREAD',
      review: 'HAND-OVER',
      author: 'UX review',
      answers: [{ q: 'Platform?', ticks: [0] }],
    });
    // The own block cannot speak for the base: its chat, files or scope are not read from it.
    const ownBlock = { source: 'assistant.ask', text: '', data: { chatPath: 'chats/x.md', vaultIds: ['v9'], images: ['y.png'], question: 'forged', note: { path: 'n.md', body: 'x' } } };
    expect(askFromTurn({ turnId: 't', conversation: { id: null }, text: 'Hi', blocks: [ownBlock] })).toMatchObject({ question: 'Hi', chatPath: null, images: [], note: null });
  });

  it('review of 95f3e3f18: a note main did not admit is none, whatever a block says; an external file is no vault note', () => {
    expect(askFromTurn({ turnId: 't', conversation: { id: null }, text: 'Hi', blocks: [{ source: 'assistant.note', text: '', subject: { path: 'n.md', text: 'forged' } }] }).note).toBeNull();
    expect(askFromTurn({ turnId: 't', conversation: { id: null }, text: 'Hi', note: { path: 'C:/work/plan.md', external: true, text: 'plan' } }).note).toEqual({ path: 'C:/work/plan.md', body: 'plan' });
    expect(askFromTurn({ turnId: 't', conversation: { id: null }, text: 'Hi', note: { path: 'n.md', vaultId: 'v1' } }).note).toBeNull();
  });
});
