import { describe, expect, it } from 'vitest';
import type { ConversationMeta, TurnStep } from '../../../../shared/conversation';
import { i18n } from '../../../../shared/i18n';
import { dayOfChat } from '../../../../shared/conversation';
import { ChatList, chatsAt } from './chat-list';
import { ModelConversations, type ModelConversationsDeps } from './model-conversations';
import { applyToolStep, TurnStream } from './streaming';

const chat = (id: string, document?: string): ConversationMeta => ({ id, title: id, updated: null, ...(document === undefined ? {} : { document }) });

describe('who gets a conversation over the chat notes (req-962)', () => {
  const started: unknown[][] = [];
  const models = new ModelConversations({
    chats: { list: () => Promise.resolve([chat('chats/a.md')]), read: () => Promise.reject(new Error('none')), truncate: () => Promise.resolve('cut' as const), annotations: () => Promise.resolve(null) },
    turns: { start: (...args: unknown[]) => (started.push(args), { result: Promise.resolve({ text: '', error: 'down' }), cancel: () => undefined }), onLanded: () => () => undefined } as ModelConversationsDeps['turns'],
    llmEnabled: () => true,
    t: i18n.t.bind(i18n),
  });
  const prepare = () => Promise.resolve({ parts: { vaults: [] } });

  it("only the default responder's own plugin: another plugin reaches no chat note, by its own name or by the Assistant's", () => {
    expect(() => models.open('tickets', { responder: 'tickets.pia', prepare })).toThrow('default responder');
    expect(() => models.open('tickets', { responder: 'assistant', prepare })).toThrow('default responder');
    expect(() => models.open('assistant', { responder: 'tickets.pia', prepare })).toThrow('default responder');
  });

  it('tells its owner that it let go, once; a restart reaches the other conversations', async () => {
    let gone = 0;
    const one = models.open('assistant', { responder: 'assistant', prepare }, () => (gone += 1));
    one.dispose();
    one.dispose();
    expect(gone).toBe(1);
  });

  it('runs its turns on the responder in main, never on a conversation target of that name', async () => {
    await models.open('assistant', { responder: 'assistant', prepare }).ask('Hi');
    expect([started[0]?.[0], started[0]?.[3]]).toEqual(['assistant', { targets: [] }]);
  });
});

describe('the list of the chat notes', () => {
  const chats = [chat('chats/2026/11/2026-11-25-a.md', 'v1::a.md'), chat('chats/2026/11/2026-11-25-day.md'), chat('chats/2026/11/2026-11-24-a.md', 'v1::a.md')];

  it('a document keeps its bound chats, a day every chat begun on it, in list order', () => {
    expect(chatsAt(chats, { document: 'v1::a.md' })).toEqual([chats[0], chats[2]]);
    expect(chatsAt(chats, { day: '2026-11-25' })).toEqual([chats[0], chats[1]]);
    expect(chatsAt([...chats, chat('chats/odd.md')], { day: '' })).toEqual([]);
    expect(dayOfChat('chats/odd.md')).toBeNull();
  });

  it('a failed listing keeps the list and says so; it is loaded once for all who look, anew once nobody did', async () => {
    let reads = 0;
    let broken = false;
    const list = new ChatList(() => ((reads += 1), broken ? Promise.reject(new Error('down')) : Promise.resolve(chats)));
    const off = list.subscribe(() => undefined);
    list.ensureLoaded();
    list.ensureLoaded();
    await Promise.resolve();
    expect([reads, list.all().length]).toEqual([1, 3]);
    broken = true;
    await list.refresh();
    expect([list.failed(), list.all().length]).toEqual([true, 3]);
    off();
    list.ensureLoaded();
    expect(reads).toBe(3);
  });
});

describe('the stream of a running turn', () => {
  const step = (phase: 'start' | 'end', id: string, ok?: boolean): TurnStep => ({ phase, id, name: 'vault_read', argsJson: '{}', ...(ok === undefined ? {} : { ok }) });

  it('a tool call runs from its start to its end; an id used again settles the latest; an end without a start is nothing', () => {
    let tools = applyToolStep([], step('start', 'a'));
    expect(tools.map((tool) => tool.state)).toEqual(['running']);
    tools = applyToolStep(applyToolStep(tools, step('end', 'a', true)), step('start', 'a'));
    expect(applyToolStep(tools, step('end', 'a', false)).map((tool) => tool.state)).toEqual(['done', 'failed']);
    expect(applyToolStep([], step('end', 'x', true))).toEqual([]);
  });

  it('takes the words, the reasoning and the steps of its turn; what an ended turn still sends is dropped', () => {
    const stream = new TurnStream(() => undefined);
    const first = stream.begin('1');
    const second = stream.begin('2');
    first.delta('old');
    second.delta('new');
    second.reasoning('why');
    second.step(step('start', 'a'));
    expect(stream.current()).toMatchObject({ taskId: '2', text: 'new', reasoning: 'why', tools: [{ id: 'a', state: 'running' }] });
    stream.end();
    second.delta('late');
    expect(stream.current()).toBeNull();
  });
});
