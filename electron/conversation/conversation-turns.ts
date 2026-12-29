/**
 * The base's turns (ADR-0133, req-878): the responders plugins registered in main, and the turns running on
 * them. A turn gets an `AbortController` under the id its caller minted, so Stop reaches every responder the same
 * way; a Stop that arrives before its turn registered is remembered and the turn starts aborted (as
 * `LlmTaskRegistry` does for a generation). No timeout (ADR-0014): only Stop ends a turn early.
 */
import { refuseTaken } from '../../shared/taken-id';
import {
  BASE_SELECTION_CONTEXT,
  type AdmittedAttachments,
  type ContextBlock,
  type RefusedAttachment,
  type ResponderImpl,
  type TurnAttachment,
  type TurnRequest,
  type TurnResult,
  type TurnSink,
  deskTurn,
  remoteTurn,
  scopedTurn,
  type TurnNote,
  type TurnSelectionFile,
} from '../../shared/conversation';
import type { AdmitOptions, AttachmentGate, NoteVerdict } from './attachment-gate';
import type { TurnProfiles } from './turn-profile';
import { TargetPrivacy } from './target-privacy';

/** A base selection block that names the file it was selected in. */
const isFileSelection = (block: ContextBlock): boolean => block.source === BASE_SELECTION_CONTEXT && typeof block.subject?.path === 'string';


/** How many Stops of turns not running yet are remembered. */
const EARLY_CANCEL_LIMIT = 32;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class ConversationTurns {
  private readonly responders = new Map<string, ResponderImpl>();
  /** SDK 1.189 (ADR-0141): per conversation target, whether its next turn's connection may read *Private*. */
  private readonly targetReaders = new Map<string, () => Promise<boolean>>();
  /** SDK 1.199 (D-293): per conversation target, whether one of its chats has read *Private* content. */
  readonly privacy: TargetPrivacy;
  /** D-312: the plugin that registered each responder; absent = the base's own. */
  private readonly owners = new Map<string, string>();
  private readonly running = new Map<string, AbortController>();
  private readonly early: string[] = [];
  /** Every turn of a window and of a page, from its start to its end, by its id. */
  private readonly turns = new Map<string, { readonly responder: string; readonly over: Promise<unknown> }>();
  /** The turns whose files are still being judged and read, by their id. */
  private readonly gathering = new Map<string, AbortController>();

  /** `gate`: admits a window's attachments (req-944); without one none is admitted. */
  constructor(
    private readonly gate: AttachmentGate | null = null,
    private readonly log: (message: string) => void = (message) => console.warn(message),
    /** Runs a turn where it stays in its own project, whatever is in front later. */
    private readonly within: <T>(work: () => Promise<T>) => Promise<T> = (work) => work(),
    private readonly profiles: Pick<TurnProfiles, 'within'> | null = null,
  ) {
    this.privacy = new TargetPrivacy(log);
  }

  /** SDK 1.189: a target's reader of its next turn; one per target id, the later registration refused. */
  registerTargetReader(targetId: string, reader: () => Promise<boolean>): () => void {
    if (this.targetReaders.has(targetId)) {
      return refuseTaken(this.log, 'reader of the target', targetId);
    }
    this.targetReaders.set(targetId, reader);
    return () => {
      if (this.targetReaders.get(targetId) === reader) {
        this.targetReaders.delete(targetId);
      }
    };
  }

  /** Whether the target's next turn may read *Private*: false with no reader, or one that rejects or answers no boolean. */
  async targetReadsPrivate(targetId: string | null): Promise<boolean> {
    const reader = targetId === null ? undefined : this.targetReaders.get(targetId);
    return reader === undefined ? false : (await reader().catch(() => false)) === true;
  }

  /**
   * Registers a responder; a second one under a taken id is refused. Returns the unregister. `owner`: the plugin
   * that registered it (D-312: only it, the base and the responder's `guests` start a turn in its conversations).
   */
  register(responder: ResponderImpl, owner?: string): () => void {
    if (this.responders.has(responder.id)) {
      return refuseTaken(this.log, 'responder', responder.id);
    }
    this.responders.set(responder.id, responder);
    if (owner !== undefined) {
      this.owners.set(responder.id, owner);
    }
    return () => {
      if (this.responders.get(responder.id) === responder) {
        this.responders.delete(responder.id);
        this.owners.delete(responder.id);
      }
    };
  }

  has(responderId: string): boolean {
    return this.responders.has(responderId);
  }

  /** The responder registered under `responderId` (req-945: the base asks it for its chat notes' annotations). */
  responder(responderId: string): ResponderImpl | undefined {
    return this.responders.get(responderId);
  }

  /**
   * A turn a window sent (req-944): never remote (main owns the mark, D-253), its attachments and its note (review of
   * 95f3e3f18) admitted by the gate and read by main, whatever text the window put on them. `caller`: the plugin that
   * started it (absent = the base); D-312: declined before anything is read when it may not write into that conversation.
   */
  runDesk(responderId: string, turn: TurnRequest, sink: TurnSink, caller?: string): Promise<TurnResult> {
    // Before anything is awaited: what the turn carries is judged in the project it was sent from.
    return this.tracked(responderId, turn, () => this.within(() => this.admitAndRun(responderId, turn, sink, caller)));
  }

  private async admitAndRun(responderId: string, turn: TurnRequest, sink: TurnSink, caller?: string): Promise<TurnResult> {
    if (!this.admitsCaller(responderId, turn, caller)) {
      this.forgetEarly(turn.turnId); // review of D-312 (L5): a Stop for a turn that never runs is not kept
      return {
        text: '',
        declined: 'foreign-conversation',
        error: `"${caller}" may not start a turn in a conversation of "${responderId}": it is another plugin's, and its responder does not name "${caller}" among its guests`,
      };
    }
    const { turnId } = turn;
    const gathering = new AbortController();
    this.gathering.set(turnId, gathering);
    try {
      return await this.withProfile(responderId, turn, () => this.gatherAndRun(responderId, turn, sink, gathering.signal));
    } finally {
      this.gathering.delete(turnId);
    }
  }

  /** `stopped`: Stop was pressed before the responder had the turn; it then starts aborted. */
  private async gatherAndRun(responderId: string, turn: TurnRequest, sink: TurnSink, stopped: AbortSignal): Promise<TurnResult> {
    const { note, ...desk } = deskTurn(turn);
    const selections = (desk.blocks ?? []).some(isFileSelection);
    if (desk.attachments === undefined && note === undefined && !selections) {
      return this.run(responderId, desk, sink);
    }
    // Review round 4's sweep: judged for the model the turn picked, not Settings' model.
    const picked: AdmitOptions = { signal: stopped, ...(desk.model === undefined || desk.model === null ? {} : { model: desk.model }) };
    const { admitted, refused } = desk.attachments === undefined ? { admitted: undefined, refused: [] } : await this.admit(desk.attachments, picked);
    const noted = note === undefined ? null : await this.admitNote(note, picked);
    const judged = selections ? await this.judgeSelections(desk.blocks ?? [], note, noted, picked) : { blocks: desk.blocks, refused: [] };
    const left = [...(noted !== null && 'refused' in noted ? [noted.refused] : []), ...refused, ...judged.refused];
    const result = await this.run(
      responderId,
      {
        ...desk,
        ...(judged.blocks === undefined ? {} : { blocks: judged.blocks }),
        ...(admitted === undefined ? {} : { attachments: admitted }),
        ...(noted !== null && 'note' in noted ? { note: noted.note } : {}),
      },
      sink,
    );
    // What main left out, then what the responder could not hand to its model.
    return left.length === 0 ? result : { ...result, refused: [...left, ...(result.refused ?? [])] };
  }

  /**
   * Review of 0a957d78a: a selection is text of a file. One of the turn's note (its path, in its vault) rides as the
   * note was decided (refused, it stays behind); one of another file is judged as that file would be, in its vault. A
   * selection of no file (a view that is no file) rides unjudged.
   */
  private async judgeSelections(blocks: readonly ContextBlock[], note: TurnNote | undefined, noted: NoteVerdict | null, picked: AdmitOptions): Promise<{ blocks: readonly ContextBlock[]; refused: RefusedAttachment[] }> {
    const sameVault = (vaultId: string | undefined): boolean => vaultId === undefined || note?.vaultId === undefined || vaultId === note.vaultId;
    const ofNote = (path: string, vaultId: string | undefined): boolean =>
      note !== undefined && sameVault(vaultId) && (path === note.path || (noted !== null && path === ('note' in noted ? noted.note.path : noted.refused.path)));
    const refused: RefusedAttachment[] = [];
    const kept: ContextBlock[] = [];
    for (const block of blocks) {
      const path = isFileSelection(block) ? (block.subject?.path ?? null) : null;
      if (path === null) {
        kept.push(block);
      } else if (ofNote(path, block.subject?.vaultId)) {
        if (noted !== null && 'note' in noted) {
          kept.push(block);
        }
      } else {
        const verdict = this.gate === null ? { path, reason: 'no-vault' as const } : await this.gate.admitSelection(path, block.subject?.vaultId, picked);
        if (verdict === null) {
          kept.push(block);
        } else {
          refused.push(verdict);
        }
      }
    }
    return { blocks: kept, refused };
  }

  /**
   * D-312: the base and the responder's own plugin start any turn; another plugin starts a new conversation, or one
   * in an existing conversation only when the responder names it among its `guests`. A responder nobody owns (the
   * base's) and one not registered are not judged here.
   */
  private admitsCaller(responderId: string, turn: TurnRequest, caller: string | undefined): boolean {
    const owner = this.owners.get(responderId);
    if (caller === undefined || owner === undefined || caller === owner || turn.conversation.id === null) {
      return true;
    }
    return this.responders.get(responderId)?.guests?.includes(caller) === true;
  }

  /** The turn's note as main decided it (none without a gate). */
  private admitNote(note: TurnNote, picked: AdmitOptions = {}): Promise<NoteVerdict> {
    return this.gate === null ? Promise.resolve({ refused: { path: note.path, reason: 'no-vault' } }) : this.gate.admitNote(note, picked);
  }

  /**
   * A turn a main-side relay passes on from the phone or Mission Control: marked remote and reduced (D-253). Only a
   * responder that declares it serves remote turns (`ResponderImpl.servesRemote`) takes one, and only from its own plugin
   * (`caller`; ADR-0215): the page of another one comes through `ctx.chats`. Never rejects: a refusal is the result's `error`.
   */
  runRemote(responderId: string, turn: TurnRequest, sink: TurnSink, caller?: string): Promise<TurnResult> {
    if (caller !== undefined && this.owners.get(responderId) !== caller) {
      this.forgetEarly(turn.turnId);
      return Promise.resolve({ text: '', error: `"${caller}" may not start a remote turn on "${responderId}": it is another plugin's.` });
    }
    if (this.responders.get(responderId)?.servesRemote !== true) {
      this.forgetEarly(turn.turnId);
      return Promise.resolve({ text: '', error: `"${responderId}" takes no remote turn (D-253): it does not declare that it serves one.` });
    }
    const remote = remoteTurn(turn);
    return this.tracked(responderId, remote, () => this.withProfile(responderId, remote, () => this.run(responderId, remote, sink)));
  }

  private async tracked(responder: string, { turnId }: TurnRequest, work: () => Promise<TurnResult>): Promise<TurnResult> {
    const over = work();
    this.turns.set(turnId, { responder, over: over.catch(() => undefined) });
    try {
      return await over;
    } finally {
      this.turns.delete(turnId);
    }
  }

  private async withProfile(responderId: string, turn: TurnRequest, work: () => Promise<TurnResult>): Promise<TurnResult> {
    const responder = this.responders.get(responderId);
    if (responder?.profileOf === undefined || this.profiles === null) {
      return work();
    }
    let begun = false;
    try {
      return await this.profiles.within(await responder.profileOf(turn), () => {
        begun = true;
        return work();
      });
    } catch (error) {
      if (begun) {
        throw error;
      }
      this.forgetEarly(turn.turnId);
      return { text: '', error: error instanceof Error ? error.message : String(error) };
    }
  }

  /** What of a window's attachments may ride a turn, each as main read it, and what was left out (none without a gate). */
  admit(attachments: readonly TurnAttachment[], options: AdmitOptions = {}): Promise<AdmittedAttachments> {
    if (this.gate === null) {
      return Promise.resolve({ admitted: [], refused: attachments.map((one) => ({ path: one.kind === 'image-data' ? one.mime : one.path, reason: 'no-vault' as const })) });
    }
    return this.gate.admit(attachments, options);
  }

  /**
   * Milestone 937: the selections of a target's turn (it runs in the window) that may not ride,
   * each judged as its file for a target's own model (`admitSelection`); every one without a gate. ADR-0141: a target
   * whose connection may read *Private* (`targetReadsPrivate`) keeps a selection of such a file, and `onPrivate` says so.
   */
  refusedSelections(
    selections: readonly TurnSelectionFile[],
    reader: Pick<AdmitOptions, 'targetReadsPrivate' | 'onPrivate'> = {},
  ): Promise<RefusedAttachment[]> {
    return this.within(() => this.judgeTargetSelections(selections, reader));
  }

  private async judgeTargetSelections(
    selections: Parameters<ConversationTurns['refusedSelections']>[0],
    reader: Pick<AdmitOptions, 'targetReadsPrivate' | 'onPrivate'>,
  ): Promise<RefusedAttachment[]> {
    const out: RefusedAttachment[] = [];
    for (const { path, vaultId, unsaved, named } of selections) {
      const verdict = this.gate === null ? { path, reason: 'no-vault' as const } : await this.gate.admitSelection(path, vaultId, { target: true, ...reader, ...(unsaved === true ? { unsaved } : {}), ...(named === true ? { named } : {}) });
      if (verdict !== null) {
        out.push(verdict);
      }
    }
    return out;
  }

  /** Runs one turn on `responderId`; never rejects — a failure, or a responder nobody registered, is the result's `error`. */
  async run(responderId: string, request: TurnRequest, sink: TurnSink): Promise<TurnResult> {
    const turn = scopedTurn(request);
    const responder = this.responders.get(responderId);
    if (responder === undefined) {
      this.forgetEarly(turn.turnId);
      return { text: '', error: `no responder "${responderId}" is registered` };
    }
    const controller = this.open(turn.turnId);
    try {
      const result = await this.within(() => responder.respond(turn, sink, controller.signal));
      // D-314: a turn that names where it was written is in its conversation; a Stop after that does not unsend it.
      const written = result.conversationId !== undefined;
      return controller.signal.aborted && !written && result.cancelled !== true && result.error === undefined ? { ...result, cancelled: true } : result;
    } catch (error) {
      return controller.signal.aborted ? { text: '', cancelled: true } : { text: '', error: messageOf(error) };
    } finally {
      if (this.running.get(turn.turnId) === controller) {
        this.running.delete(turn.turnId);
      }
    }
  }

  /** Stops what runs on the responders of a plugin, and waits until it is over. */
  async stopOf(owner: string): Promise<void> {
    const own = [...this.turns].filter(([, { responder }]) => this.owners.get(responder) === owner);
    own.forEach(([turnId]) => this.cancel(turnId));
    await Promise.all(own.map(([, { over }]) => over));
  }

  /** How many answers are being written. */
  get runningCount(): number {
    return this.running.size;
  }

  /** Stop. Returns whether a running turn was aborted; an id not running yet is remembered. */
  cancel(turnId: string): boolean {
    const controller = this.running.get(turnId);
    if (controller === undefined) {
      this.gathering.get(turnId)?.abort();
      this.early.push(turnId);
      if (this.early.length > EARLY_CANCEL_LIMIT) {
        this.early.shift();
      }
      return false;
    }
    controller.abort();
    this.running.delete(turnId);
    return true;
  }

  /** A remembered Stop of a turn that ends without running goes, so it never meets a later turn of that id. */
  private forgetEarly(turnId: string): void {
    const at = this.early.indexOf(turnId);
    if (at !== -1) {
      this.early.splice(at, 1);
    }
  }

  private open(turnId: string): AbortController {
    const controller = new AbortController();
    this.running.get(turnId)?.abort();
    this.running.set(turnId, controller);
    const early = this.early.indexOf(turnId);
    if (early !== -1) {
      this.early.splice(early, 1);
      controller.abort();
    }
    return controller;
  }
}
