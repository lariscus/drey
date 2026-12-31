/**
 * The Assistant's model as a responder (ADR-0133, req-878): the base starts its turn and owns Stop. The turn is
 * the chat engine's ask, the request riding the turn's `extra` (the composer and context providers carry it as base
 * fields with req-881 and req-883); the turn id is the generation's task id, so Stop cancels that generation. What
 * the engine streams under a task id goes to that turn's sink.
 */
import {
  type AdmittedAttachments,
  type ChatAnnotations,
  type ConversationRef,
  type ResponderImpl,
  type TurnAttachment,
  type TurnRequest,
  type TurnResult,
  type TurnSink,
  type TurnStep,
  turnAttachments,
  refusedImageData,
} from '../../../shared/conversation';
import type { TurnProfileRequest } from '../../../shared/plugin-api';
import { ASSISTANT_RESPONDER_ID, type AskFile, type AskRequest } from '../shared/ask.js';
import { askOfTurn, type AwayAsk } from '../shared/ask-turn.js';
import type { ChatAskResult } from './chat-engine';

export interface AssistantResponderDeps {
  readonly ask: (request: AskRequest, taskId: string, signal: AbortSignal) => Promise<ChatAskResult>;
  /** What a message from a page outside Drey asks besides its words (`away-chats.ts`). */
  readonly awayAsk?: (turnId: string) => AwayAsk | undefined;
  /** The profile a message runs with; rejects with a sentence for the owner where it cannot. */
  readonly profileOf?: (request: AskRequest, turnId: string) => Promise<TurnProfileRequest>;
  /** What the model gets of the PDFs of such a message, as main judged and described them. */
  readonly admit?: (files: NonNullable<AwayAsk['files']>, signal: AbortSignal) => Promise<AdmittedAttachments>;
  /** Cancels the generation running (or about to run) under the task id. */
  readonly cancel: (taskId: string) => void;
  /** req-581, req-945: the turn manifests of a chat note, kept on this machine — its annotations for the base's read. */
  readonly annotations?: (chatPath: string) => Promise<ChatAnnotations | null>;
}

const askFile = (one: TurnAttachment): AskFile[] => (one.kind === 'file' && one.text !== undefined ? [{ path: one.path, body: one.text, ...(one.vaultId === undefined ? {} : { vaultId: one.vaultId }) }] : []);

export class AssistantResponder implements ResponderImpl {
  readonly id = ASSISTANT_RESPONDER_ID;
  readonly servesRemote = true;
  private readonly sinks = new Map<string, TurnSink>();

  constructor(private readonly deps: AssistantResponderDeps) {}

  /** req-945: the base reads the chat note; the Assistant adds the manifests of its turns (an answer's Details). */
  annotations(conversation: ConversationRef): Promise<ChatAnnotations | null> {
    return conversation.id === null || this.deps.annotations === undefined ? Promise.resolve(null) : this.deps.annotations(conversation.id);
  }

  profileOf(turn: TurnRequest): Promise<TurnProfileRequest> {
    return this.deps.profileOf?.(askOfTurn(turn, this.deps.awayAsk?.(turn.turnId)), turn.turnId) ?? Promise.resolve({});
  }

  /** The engine's stream of the task `taskId`, to its turn's sink; a task no turn holds is dropped. */
  delta(taskId: string, text: string): void {
    this.sinks.get(taskId)?.delta(text);
  }

  reasoning(taskId: string, text: string): void {
    this.sinks.get(taskId)?.reasoning(text);
  }

  step(taskId: string, step: TurnStep): void {
    this.sinks.get(taskId)?.step(step);
  }

  async respond(turn: TurnRequest, sink: TurnSink, signal: AbortSignal): Promise<TurnResult> {
    // A malformed request throws (the bug-10 rule: a visible error, never a degraded answer); the base makes it `error`.
    // req-944 (SDK 1.169): through the one rule of a remote turn (D-253); on a desk, the base's fields first
    // (attachments, the selection block, Web) and the ask in `extra` for the rest.
    const own = this.deps.awayAsk?.(turn.turnId);
    const asked = askOfTurn(turn, own);
    const taskId = turn.turnId;
    const onAbort = (): void => this.deps.cancel(taskId);
    if (signal.aborted) {
      onAbort();
    }
    signal.addEventListener('abort', onAbort, { once: true });
    this.sinks.set(taskId, sink);
    try {
      const files = own?.files === undefined ? null : ((await this.deps.admit?.(own.files, signal)) ?? null);
      const request = files === null ? asked : { ...asked, extraFiles: files.admitted.flatMap(askFile) };
      const result = await this.deps.ask(request, taskId, signal);
      const text = result.outcome.kind === 'answer' ? result.outcome.text : result.outcome.summary;
      // D-314: the turn is written; what failed after it rides beside the answer.
      // An image sent as data has no file in the vault: the ask cannot carry it.
      const refused = [...(files?.refused ?? []), ...(result.refused ?? []), ...refusedImageData(turnAttachments(turn))];
      return { text, conversationId: result.chatPath, detail: result, ...(refused.length === 0 ? {} : { refused }), ...(result.afterWrite === undefined ? {} : { afterWrite: result.afterWrite }) };
    } finally {
      this.sinks.delete(taskId);
      signal.removeEventListener('abort', onAbort);
    }
  }
}
