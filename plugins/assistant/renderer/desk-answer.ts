/**
 * The window's half of an answer that the owner gave beside the chat (ADR-0223, `main/desk-answers.ts`): the message goes
 * out as one he sends in the chat, with the note of the chat where that is open, and the panel stays where it is.
 */
import type { AskRequest } from '../shared/ask.js';
import type { ChatSummary } from '../shared/chat-note.js';
import { parseAnswers } from '../shared/chat-question.js';
import { TURN_ABORTED, type AssistantTurnResult } from './assistant-turns.js';

export interface DeskAnswerPorts {
  listChats(): Promise<readonly ChatSummary[]>;
  /** The note as its open tab holds it; null when it is not open. */
  noteDoc(path: string, vaultId?: string): { readonly path: string; readonly body: string; readonly vaultId: string | null } | null;
  web(): boolean;
  ask(request: AskRequest, taskId: string): Promise<AssistantTurnResult>;
  /** A model without tools answers with the whole note anew. */
  suggestChange(request: { vaultId: string | null; path: string; after: string; why: string }): Promise<unknown>;
  /** What came of the call `id`. */
  answered(said: { readonly id: string; readonly chat?: string; readonly error?: string; readonly cancelled?: true }): Promise<unknown>;
}

/** The note of a chat by the key the chat keeps of it. */
function noteOf(ports: DeskAnswerPorts, docKey: string | null): AskRequest['note'] {
  const [vault = '', path = ''] = docKey?.split('::') ?? [];
  const note = docKey === null ? null : ports.noteDoc(path, vault === '' ? undefined : vault);
  return note === null ? null : { path: note.path, body: note.body, ...(note.vaultId === null ? {} : { vaultId: note.vaultId }) };
}

/** Runs one call and answers it, one it cannot read as well: main waits. A payload without an id is dropped. */
export async function answerAtDesk(ports: DeskAnswerPorts, data: unknown): Promise<void> {
  const { id, turnId, chat, text, answers } = (data ?? {}) as Record<string, unknown>;
  if (typeof id !== 'string') {
    return;
  }
  try {
    const picked = parseAnswers(answers);
    if (typeof turnId !== 'string' || typeof chat !== 'string' || typeof text !== 'string' || picked === undefined) {
      throw new Error('The answer has not the shape of one.');
    }
    const noteKey = (await ports.listChats()).find(({ path }) => path === chat)?.note ?? null;
    const note = noteOf(ports, noteKey);
    const done = await ports.ask({ question: text, note, extraFiles: [], images: [], chatPath: chat, noteKey, vaultIds: [], web: ports.web(), answers: picked, typed: true }, turnId);
    if (note !== null && done.outcome.kind === 'edit') {
      await ports.suggestChange({ vaultId: note.vaultId ?? null, path: note.path, after: done.outcome.after, why: done.outcome.summary });
    }
    await ports.answered({ id, chat: done.chatPath });
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    await ports.answered({ id, ...(why === TURN_ABORTED ? { cancelled: true } : { error: why }) });
  }
}
