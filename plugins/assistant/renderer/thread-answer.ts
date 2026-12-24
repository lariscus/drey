/**
 * The answer to the owner's comments (req-849; a reply answered at once until then, req-699): he presses
 * *Send to Pia*, the base hands over the note and every thread that waits for an answer, and the model
 * answers in each of them in one turn (`send`). The turn runs
 * in the note's chat — its newest, a new one only when it has none — but the panel stays where it is
 * (D3: the chat never switches by itself): the answer shows in the thread, and the chat keeps the turn for
 * whoever opens it. One send at a time, in the order they came. The model off: nothing is taken, so
 * nothing is sent.
 *
 * Pure of the DOM and the SDK: everything it needs comes in as ports.
 */
import type { AfterWriteFailure, CommentAnswer, CommentReviseRequest, CommentSuggestResult } from '../../../shared/plugin-api/renderer';
import type { AskRequest, AssistantOutcome } from '../shared/ask';
import type { ChatSummary } from '../shared/chat-note';
import { sendBlock } from '../shared/thread-reply.js';
import { docKeyOf } from './work.js';

export interface ThreadAnswerPorts {
  llmEnabled(): boolean;
  /** The note as its open tab holds it; null when it is not open. */
  noteDoc(path: string, vaultId?: string): { path: string; body: string; vaultId: string | null } | null;
  /** Every chat note, newest first. */
  listChats(): Promise<readonly ChatSummary[]>;
  ask(request: AskRequest, taskId: string): Promise<{ chatPath: string; outcome: AssistantOutcome; afterWrite?: readonly AfterWriteFailure[]; held?: true }>;
  cancel(taskId: string): Promise<unknown>;
  /** D-314: the answer is written, but these steps after the write failed: said apart from the thread's answer. */
  afterWrite?(failed: readonly AfterWriteFailure[]): void;
  /**
   * A whole-document reply of a model without tools becomes one change (req-404, req-830); its answer is the thread's
   * own message, and a refusal of the store follows it there (D-284).
   */
  suggestChange(request: { vaultId: string | null; path: string; after: string; why?: string }): Promise<CommentSuggestResult>;
  /** The turn's line in the chat: how many threads he sent. */
  question(count: number): string;
  /** Who signs an answer the base has to write into the thread itself. */
  readonly author: () => string;
  /** The turn was written into this chat: the panel reloads it when that chat is on screen. */
  landed(chatPath: string): void;
  newId(): string;
}

export type ThreadAnswers = (request: CommentReviseRequest) => CommentAnswer | undefined;

export function createThreadAnswers(ports: ThreadAnswerPorts): ThreadAnswers {
  let queue: Promise<unknown> = Promise.resolve();

  return (request) => {
    const { send } = request;
    const threads = request.threads.filter((t) => send.threadIds.includes(t.id));
    if (threads.length === 0 || !ports.llmEnabled()) {
      return undefined;
    }
    const taskId = ports.newId();
    let cancelled = false;
    let started = false;

    const run = async (): Promise<{ text: string; author: string } | null> => {
      const note = cancelled ? null : ports.noteDoc(request.path, request.vaultId);
      if (note === null) {
        return null;
      }
      const noteKey = docKeyOf(note.vaultId, note.path);
      const chatPath = (await ports.listChats()).find((chat) => chat.note === noteKey)?.path ?? null;
      if (cancelled) {
        return null;
      }
      started = true;
      const result = await ports.ask(
        {
          question: ports.question(threads.length),
          note: { path: note.path, body: note.body, ...(note.vaultId !== null ? { vaultId: note.vaultId } : {}) },
          extraFiles: [],
          images: [],
          chatPath,
          noteKey,
          // The answer is about this note: the tools reach it and nothing else, and nothing leaves the machine.
          vaultIds: [],
          web: false,
          reply: sendBlock(note.path, threads, send.rejected),
        },
        taskId,
      );
      ports.landed(result.chatPath);
      if (result.afterWrite !== undefined) {
        ports.afterWrite?.(result.afterWrite);
      }
      if (result.held === true) {
        return { text: '', author: ports.author() }; // the words stay in the chat: the conversation read a Private folder
      }
      if (result.outcome.kind === 'edit') {
        const written = await ports.suggestChange({ vaultId: note.vaultId, path: note.path, after: result.outcome.after });
        const refused = written.refused === null ? '' : `\n\n${written.refused.words}`;
        return { text: `${result.outcome.summary}${refused}`, author: ports.author() };
      }
      return { text: result.outcome.text, author: ports.author() };
    };

    const done = queue.then(run).catch(() => null);
    queue = done;
    return {
      done,
      cancel: () => {
        cancelled = true;
        if (started) {
          void ports.cancel(taskId);
        }
      },
    };
  };
}
