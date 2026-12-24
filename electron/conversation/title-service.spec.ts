import { describe, expect, it } from 'vitest';
import { ConversationTitleService, type TitleConnection } from './title-service';
import { TITLE_MAX_OUTPUT_TOKENS, TITLE_SYSTEM, parseChatNote, type ChatNoteTurn } from '../../shared/conversation';
import { VaultChatNoteStore } from '../../shared/conversation/vault-store';
import type { ChatMessage, LlmChatResult } from '../../shared/llm';
import type { SpendReport } from '../../shared/budget';

/** An in-memory chats folder behind the base's chat-note store — the same store the Assistant writes through. */
function chatNotes() {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => {
      const text = files.get(path);
      if (text === undefined) {
        throw new Error(`missing ${path}`);
      }
      return text;
    },
    writeAnnounced: async (path, text) => {
      files.set(path, text);
      return 0;
    },
    listMarkdownFiles: async () => [...files.keys()],
    now: () => new Date(2026, 11, 12, 10, 0, 0),
  });
  return { files, store, titleOf: (path: string) => parseChatNote(files.get(path)!).frontmatter.title };
}

const turn = (role: 'user' | 'assistant', text: string): ChatNoteTurn => ({
  role,
  at: '2026-12-12T10:00:00',
  meta: {},
  text,
  attachments: [],
  tool: [],
  context: [],
  contextStatus: null,
  start: 0,
});

const HOSTED: TitleConnection = { enabled: true, provider: 'anthropic', model: 'claude-sonnet-5-5', baseUrl: 'https://api.anthropic.com' };
const LOCAL: TitleConnection = { enabled: true, provider: 'lmstudio', model: 'qwen3', baseUrl: 'http://127.0.0.1:1234/v1' };

function service(answer: (messages: ChatMessage[]) => Promise<LlmChatResult>, connection: TitleConnection = HOSTED) {
  const calls: Array<{ messages: ChatMessage[]; maxOutputTokens: number; temperature: number | undefined }> = [];
  const spent: SpendReport[] = [];
  const logs: string[] = [];
  const titles = new ConversationTitleService({
    chat: (messages, options) => {
      calls.push({ messages, maxOutputTokens: options.maxOutputTokens, temperature: options.temperature });
      return answer(messages);
    },
    connection: () => connection,
    spend: async (report) => void spent.push(report),
    log: (message) => void logs.push(message),
    now: () => new Date('2026-12-12T09:00:00Z'),
  });
  return { titles, calls, spent, logs };
}

async function firstExchange(notes: ReturnType<typeof chatNotes>, question: string, answer: string): Promise<string> {
  const id = await notes.store.create({ text: question, provider: 'anthropic' });
  await notes.store.append(id, turn('user', question));
  await notes.store.append(id, turn('assistant', answer));
  return id;
}

describe('ConversationTitleService (req-874)', () => {
  it('titles a conversation after its first exchange, from a plain capped call in the conversation\'s language', async () => {
    const notes = chatNotes();
    const id = await firstExchange(notes, 'wie riggen wir den spinnaker bei starkwind und welcher schot', 'Mit dem kleinen Spinnaker …');
    const { titles, calls } = service(async () => ({ text: '  "Spinnaker bei Starkwind."\nGern.' }));

    const outcome = await titles.afterFirstExchange({ store: notes.store, id, placeholder: notes.titleOf(id)!, question: 'wie riggen wir den spinnaker bei starkwind und welcher schot', answer: 'Mit dem kleinen Spinnaker …' });

    expect(outcome).toBe('titled');
    expect(notes.titleOf(id)).toBe('Spinnaker bei Starkwind');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.maxOutputTokens).toBe(TITLE_MAX_OUTPUT_TOKENS);
    expect(calls[0]!.temperature).toBe(0.2); // D-223: the provider no longer fills a default in
    expect(calls[0]!.messages[0]).toEqual({ role: 'system', content: TITLE_SYSTEM });
    expect(calls[0]!.messages[1]!.content).toContain('User: wie riggen wir');
    expect(calls[0]!.messages[1]!.content).toContain('Assistant: Mit dem kleinen Spinnaker');
    expect(parseChatNote(notes.files.get(id)!).turns).toHaveLength(2);
  });

  it('keeps a title the owner set by hand — before the call and while it runs', async () => {
    const notes = chatNotes();
    const before = await firstExchange(notes, 'Frage eins', 'Antwort.');
    const placeholderBefore = notes.titleOf(before)!;
    await notes.store.setTitle(before, 'Mein Titel');
    const early = service(async () => ({ text: 'Generierter Titel' }));
    expect(await early.titles.afterFirstExchange({ store: notes.store, id: before, placeholder: placeholderBefore, question: 'Frage eins', answer: 'Antwort.' })).toBe('kept-own');
    expect(notes.titleOf(before)).toBe('Mein Titel');

    const during = await firstExchange(notes, 'Frage zwei', 'Antwort.');
    const placeholderDuring = notes.titleOf(during)!;
    const late = service(async () => {
      await notes.store.setTitle(during, 'Von Hand');
      return { text: 'Generierter Titel' };
    });
    expect(await late.titles.afterFirstExchange({ store: notes.store, id: during, placeholder: placeholderDuring, question: 'Frage zwei', answer: 'Antwort.' })).toBe('kept-own');
    expect(notes.titleOf(during)).toBe('Von Hand');
  });

  it('never races a turn write: the title and a turn landing at once both stay', async () => {
    const notes = chatNotes();
    const id = await firstExchange(notes, 'Frage', 'Antwort.');
    const placeholder = notes.titleOf(id)!;
    const { titles } = service(async () => ({ text: 'Neuer Titel' }));

    await Promise.all([
      titles.afterFirstExchange({ store: notes.store, id, placeholder, question: 'Frage', answer: 'Antwort.' }),
      notes.store.append(id, turn('user', 'Und weiter?')),
      notes.store.append(id, turn('assistant', 'Weiter so.')),
    ]);

    const view = parseChatNote(notes.files.get(id)!);
    expect(view.frontmatter.title).toBe('Neuer Titel');
    expect(view.turns.map((t) => t.text)).toEqual(['Frage', 'Antwort.', 'Und weiter?', 'Weiter so.']);
  });

  it('falls back to today\'s title on a malformed answer, a failed call or the LLM switched off', async () => {
    const notes = chatNotes();
    const id = await firstExchange(notes, 'Worum geht es?', 'Um Segel.');
    const request = { store: notes.store, id, placeholder: notes.titleOf(id)!, question: 'Worum geht es?', answer: 'Um Segel.' };

    for (const reply of ['""', ' . ', '', 'x']) {
      expect(await service(async () => ({ text: reply })).titles.afterFirstExchange(request)).toBe('fallback');
    }
    expect(await service(async () => Promise.reject(new Error('model down'))).titles.afterFirstExchange(request)).toBe('fallback');
    const off = service(async () => ({ text: 'Titel' }), { ...HOSTED, enabled: false });
    expect(await off.titles.afterFirstExchange(request)).toBe('fallback');
    expect(off.calls).toHaveLength(0);
    expect(notes.titleOf(id)).toBe('Worum geht es?');
  });

  it('a store that refuses the write is a fallback, never a rejection', async () => {
    const { titles } = service(async () => ({ text: 'Ein Titel' }));
    const store = { id: 'broken', setTitle: () => Promise.reject(new Error('gone')) };
    expect(await titles.afterFirstExchange({ store, id: 'x', placeholder: 'x', question: 'q', answer: '' })).toBe('fallback');
  });

  it('books a hosted call on the connection\'s key like a turn; a local model books nothing', async () => {
    const notes = chatNotes();
    const id = await firstExchange(notes, 'Frage', 'Antwort.');
    const request = { store: notes.store, id, placeholder: notes.titleOf(id)!, question: 'Frage', answer: 'Antwort.' };
    const usage = { inputTokens: 1_000, outputTokens: 10 };

    const hosted = service(async () => ({ text: 'Ein Titel', usage }));
    await hosted.titles.afterFirstExchange(request);
    expect(hosted.spent).toEqual([{ key: null, ref: `title:chat-notes:${id}`, at: '2026-12-12T09:00:00.000Z', costUsd: 0.0021 }]);

    const local = service(async () => ({ text: 'Ein Titel', usage }), LOCAL);
    await local.titles.afterFirstExchange(request);
    expect(local.spent).toEqual([]);
  });

  it('L4: an exchange drawn from a Local only folder keeps the owner\'s first words — no model titles it, a local one neither', async () => {
    const notes = chatNotes();
    const id = await firstExchange(notes, 'Frage', 'Antwort aus dem privaten Ordner.');
    const placeholder = notes.titleOf(id)!;
    const hosted = service(async () => ({ text: 'Ein Titel' }));
    expect(await hosted.titles.afterFirstExchange({ store: notes.store, id, placeholder, question: 'Frage', answer: 'Antwort aus dem privaten Ordner.', readPrivate: true })).toBe('fallback');
    expect(hosted.calls).toEqual([]);
    expect(notes.titleOf(id)).toBe(placeholder);
    const local = service(async () => ({ text: 'Ein Titel' }), LOCAL);
    expect(await local.titles.afterFirstExchange({ store: notes.store, id, placeholder, question: 'Frage', answer: 'Antwort aus dem privaten Ordner.', readPrivate: true })).toBe('fallback');
    expect(local.calls).toEqual([]);
    expect(notes.titleOf(id)).toBe(placeholder);
  });
});
