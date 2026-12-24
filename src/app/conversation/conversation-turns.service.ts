import { refuseTaken } from '../../../shared/taken-id';
import { warnInLog } from '../services/log.service';
import { Injectable } from '@angular/core';
import type {
  ConversationModels,
  ConversationRef,
  ConversationResponder,
  ModelChoice,
  ConversationTarget,
  TurnAttachment,
  TurnHandle,
  TurnRequest,
  TurnResult,
  TurnSink,
  Unsubscribe,
} from '../../../shared/plugin-api/renderer';
import type { TurnSinkEvent } from '../../../shared/ipc-api';
import {
  deskTurn,
  type AdmittedAttachments,
  type RefusedAttachment,
  type TurnSelectionFile,
  BASE_SELECTION_CONTEXT,
  type ContextBlock,
  type TurnNote,
  responderOfTarget,
  runTargetTurn,
  runWholeTurn,
  type AdaptedTarget,
} from '../../../shared/conversation';
import { bindingTarget } from './private-target';

/** The main process's half of a turn, as the preload offers it. */
export interface ConversationTurnsBackend {
  conversationTurn(responderId: string, turn: TurnRequest, caller?: string): Promise<TurnResult>;
  conversationCancel(turnId: string): Promise<boolean>;
  conversationAdmit(attachments: readonly TurnAttachment[], selections?: readonly TurnSelectionFile[], targetId?: string): Promise<AdmittedAttachments>;
  onConversationSink(listener: (event: TurnSinkEvent) => void): () => void;
}

/**
 * Where a turn is started from: the targets of the plugin host (a turn on one runs here), and D-312 the plugin whose
 * `startTurn` it is — stamped by the plugin host, never by the plugin; absent = the base. Main judges it.
 */
export interface TurnOrigin {
  readonly targets: readonly ConversationTarget[];
  readonly caller?: string;
  /** Review of D-312: the plugin that registered a target; absent = targets are not judged (the base's own calls). */
  readonly ownerOf?: (targetId: string) => string | null;
}

/**
 * Review of D-312: a target runs here, not in main, so its turn is judged here by main's rule — another plugin's turn
 * into one of its existing conversations only when the target names that plugin among its `guests`.
 */
function declinesOnTarget(target: ConversationTarget, turn: TurnRequest, { caller, ownerOf }: TurnOrigin): TurnResult | null {
  const owner = ownerOf?.(target.id) ?? null;
  if (caller === undefined || owner === null || owner === caller || turn.conversation.id === null || target.guests?.includes(caller) === true) {
    return null;
  }
  return { text: '', declined: 'foreign-conversation', error: `"${caller}" may not start a turn in a conversation of "${target.id}": it is another plugin's, and it does not name "${caller}" among its guests` };
}

/** An open document's live text, as the editor holds it, and whether it is of no vault file; null when no tab holds `path`. */
export interface LiveDocument {
  readonly buffer: string;
  readonly dirty: boolean;
  readonly unsaved: boolean;
}

/** The tab of `path` a turn may take a text from; `vaultId`: of that vault (a turn's note), else the active one's. */
export type LiveDocuments = (path: string, vaultId?: string) => LiveDocument | null;

/**
 * Milestone 857's third later change: the tab a turn may take a text from — a text doc of the turn's vault (the
 * active one, as main judges it), or an unsaved tab of no vault. Never another vault's doc of the same path.
 */
export function liveDocOf(
  doc: {
    readonly vaultId: string | null;
    readonly kind: string;
    readonly bufferContent: string;
    readonly savedContent: string;
    readonly askOnSave?: boolean;
    readonly readOnly?: boolean;
  } | null,
  activeVaultId: string | null,
): LiveDocument | null {
  // SDK 1.179: a read-only claimed file's text never rides a turn, from any host; main then refuses the bare note.
  if (doc === null || doc.kind !== 'text' || doc.readOnly === true || (doc.vaultId !== null && doc.vaultId !== activeVaultId)) {
    return null;
  }
  return { buffer: doc.bufferContent, dirty: doc.savedContent !== doc.bufferContent, unsaved: doc.vaultId === null || doc.askOnSave === true };
}

/**
 * Milestone 857's second later change: the text of a tab rides as the editor holds it, bound to its path here in the
 * base — never as a plugin put it on the attachment. A vault file open with unsaved edits goes as a `scratch` named by
 * the file (main judges the file and takes this text); an unsaved tab carries the text its tab holds, or none.
 */
export function withLiveText(attachments: readonly TurnAttachment[], live: LiveDocuments): TurnAttachment[] {
  return attachments.map((one): TurnAttachment => {
    if (one.kind === 'file') {
      const doc = live(one.path);
      return doc?.dirty === true && !doc.unsaved ? { kind: 'scratch', path: one.path, text: doc.buffer } : { kind: 'file', path: one.path };
    }
    if (one.kind === 'scratch') {
      const doc = live(one.path);
      const { text: _dropped, unsaved: _claimed, ...named } = one;
      return doc === null ? named : { ...named, text: doc.buffer, ...(doc.unsaved ? { unsaved: true as const } : {}) };
    }
    return one;
  });
}

/**
 * Review of 95f3e3f18: the note's text is the editor's too, bound here to the note's path and vault — the plugin's
 * text is dropped. A note whose tab is not open rides without one; main reads the file. A file outside the vaults or
 * an unsaved tab rides its tab's text, or none.
 */
export function withLiveNote(note: TurnNote, live: LiveDocuments): TurnNote {
  const { text: _dropped, ...named } = note;
  const doc = live(note.path, note.vaultId);
  return doc === null ? named : { ...named, text: doc.buffer };
}

/**
 * The renderer's side of the responders (ADR-0133, req-878): who answers (the names plugins register, then
 * every conversation target through its adapter) and the turns started from here. A turn on a target runs its `send`
 * here; every other turn runs on the responder its plugin registered in main, and what it streams comes back by its
 * turn id. Stop is the handle's `cancel` either way.
 */
@Injectable({ providedIn: 'root' })
export class ConversationTurnsService {
  private readonly named: ConversationResponder[] = [];
  private readonly sinks = new Map<string, Partial<TurnSink>>();
  private backendValue: ConversationTurnsBackend | null = null;
  private unlisten: (() => void) | null = null;
  private readonly landed = new Set<(chat: string) => void>();
  private live: LiveDocuments = () => null;

  /** req-962: a turn started in this window was written into a chat note: who shows that note reads it again. */
  onLanded(listener: (chat: string) => void): Unsubscribe {
    this.landed.add(listener);
    return () => {
      this.landed.delete(listener);
    };
  }

  /** The editor's open documents, handed in by the plugin host (no tab open = every scratch rides without text). */
  useLiveDocuments(live: LiveDocuments): void {
    this.live = live;
  }

  /** Specs hand a fake; the app reads `window.dreyApi` on first use. */
  useBackend(backend: ConversationTurnsBackend): void {
    this.unlisten?.();
    this.unlisten = null;
    this.backendValue = backend;
  }

  register(responder: ConversationResponder): Unsubscribe {
    if (this.named.some((entry) => entry.id === responder.id)) {
      return refuseTaken(warnInLog, 'responder', responder.id); // i18n-ignore: a log line's noun
    }
    this.named.push(responder);
    return () => {
      const at = this.named.indexOf(responder);
      if (at >= 0) {
        this.named.splice(at, 1);
      }
    };
  }

  /** The named responders, then the adapter of every target (the plugin host's, passed in) whose id no name took. */
  responders(targets: readonly ConversationTarget[]): readonly ConversationResponder[] {
    const taken = new Set(this.named.map((entry) => entry.id));
    return [...this.named, ...targets.filter((target) => !taken.has(target.id)).map(responderOfTarget)];
  }

  /**
   * req-880: the model menu of `responderId` for a conversation — the named responder's `models`, else the target's
   * through its adapter; null when neither offers one.
   */
  models(responderId: string, conversation: ConversationRef, options: { readonly fresh?: boolean }, targets: readonly ConversationTarget[]): Promise<ConversationModels | null> {
    const responder = this.responderOf(responderId, targets);
    return responder?.models === undefined ? Promise.resolve(null) : responder.models(conversation, options);
  }

  /** req-880: a pick of that menu; rejects with the reason the responder refused it. */
  async choose(responderId: string, conversation: ConversationRef, choice: ModelChoice, targets: readonly ConversationTarget[]): Promise<void> {
    const responder = this.responderOf(responderId, targets);
    if (responder?.choose === undefined) {
      throw new Error(`"${responderId}" offers no model menu`);
    }
    await responder.choose(conversation, choice);
  }

  private responderOf(responderId: string, targets: readonly ConversationTarget[]): ConversationResponder | undefined {
    return this.responders(targets).find((entry) => entry.id === responderId);
  }

  /**
   * Starts a turn: on a target of `targets` through its adapter when no name took its id, else in main. A turn from
   * here is a desk turn (D-253: main alone marks one remote). A target that takes the turn whole (SDK 1.174,
   * `sendTurn`) gets it named only: it starts the turn on its responder here, and the texts are bound then.
   */
  start(responderId: string, request: TurnRequest, sink: Partial<TurnSink>, origin: TurnOrigin): TurnHandle {
    const { targets, caller } = origin;
    const desk = deskTurn(request);
    const target = this.named.some((entry) => entry.id === responderId) ? undefined : targets.find((entry) => entry.id === responderId);
    const declined = target === undefined ? null : declinesOnTarget(target, desk, origin);
    if (declined !== null) {
      return { result: Promise.resolve(declined), cancel: () => undefined };
    }
    if (target?.sendTurn !== undefined) {
      const controller = new AbortController();
      return { result: runWholeTurn({ sendTurn: target.sendTurn.bind(target) }, desk, controller.signal), cancel: () => controller.abort() };
    }
    const turn = {
      ...desk,
      ...(desk.attachments === undefined ? {} : { attachments: withLiveText(desk.attachments, this.live) }),
      ...(desk.note === undefined ? {} : { note: withLiveNote(desk.note, this.live) }),
    };
    if (target !== undefined) {
      const controller = new AbortController();
      return { result: this.runOnTarget(target, turn, controller.signal), cancel: () => controller.abort() };
    }
    return this.startInMain(responderId, turn, sink, caller);
  }

  /**
   * req-944: a target's turn carries only the attachments main admitted, with the text main read; none when it cannot
   * say. Milestone 937: a selection of a file rides only when main admits it as that file (the
   * target's model is its own: hosted rights); one main could not judge stays behind too.
   */
  private async runOnTarget(target: AdaptedTarget, turn: TurnRequest, signal: AbortSignal): Promise<TurnResult> {
    const attachments = turn.attachments ?? [];
    const selections = (turn.blocks ?? []).flatMap(selectionFileOf);
    if (attachments.length === 0 && selections.length === 0) {
      return runTargetTurn(target, turn, signal);
    }
    const unchecked = (path: string): RefusedAttachment => ({ path, reason: 'unchecked' });
    let admitted: AdmittedAttachments = { admitted: [], refused: attachments.map((one) => unchecked(one.kind === 'image-data' ? one.mime : one.path)), selections: selections.map((one) => unchecked(one.path)) };
    try {
      admitted = await this.backend().conversationAdmit(attachments, selections, target.id);
    } catch (error) {
      console.warn('the attachments of a turn could not be admitted; it goes without them:', error);
    }
    if (signal.aborted) {
      return { text: '', cancelled: true };
    }
    const held = new Set((admitted.selections ?? []).map((one) => one.path));
    const blocks = turn.blocks?.filter((block) => !held.has(selectionFileOf(block)[0]?.path ?? ''));
    const result = await runTargetTurn(bindingTarget(target, admitted), { ...turn, ...(blocks === undefined ? {} : { blocks }), ...(turn.attachments === undefined ? {} : { attachments: admitted.admitted }) }, signal);
    const refused = [...admitted.refused, ...(admitted.selections ?? [])];
    return refused.length === 0 ? result : { ...result, refused };
  }

  private startInMain(responderId: string, turn: TurnRequest, sink: Partial<TurnSink>, caller: string | undefined): TurnHandle {
    const backend = this.backend();
    this.sinks.set(turn.turnId, sink);
    const result = (caller === undefined ? backend.conversationTurn(responderId, turn) : backend.conversationTurn(responderId, turn, caller))
      .then((ended): TurnResult => {
        const { conversationId } = ended;
        if (conversationId !== undefined) {
          [...this.landed].forEach((listener) => listener(conversationId));
        }
        return ended;
      })
      .catch((error: unknown): TurnResult => ({ text: '', error: error instanceof Error ? error.message : String(error) }))
      .finally(() => this.sinks.delete(turn.turnId));
    return { result, cancel: () => void backend.conversationCancel(turn.turnId).catch(() => false) };
  }

  private backend(): ConversationTurnsBackend {
    this.backendValue ??= window.dreyApi;
    this.unlisten ??= this.backendValue.onConversationSink((event) => this.deliver(event));
    return this.backendValue;
  }

  private deliver(event: TurnSinkEvent): void {
    const sink = this.sinks.get(event.turnId);
    if (event.kind === 'delta') {
      sink?.delta?.(event.text);
    } else if (event.kind === 'reasoning') {
      sink?.reasoning?.(event.text);
    } else {
      sink?.step?.(event.step);
    }
  }
}

/** The file a selection block was made in (milestone 937); none for a selection of no file. */
function selectionFileOf(block: ContextBlock): TurnSelectionFile[] {
  const path = block.subject?.path;
  if (block.source !== BASE_SELECTION_CONTEXT || typeof path !== 'string' || path === '') {
    return [];
  }
  const vaultId = block.subject?.vaultId;
  return [{ path, ...(typeof vaultId === 'string' ? { vaultId } : block.subject?.unsaved === true ? { unsaved: true as const } : {}) }];
}
