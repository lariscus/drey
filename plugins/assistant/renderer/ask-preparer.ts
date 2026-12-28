/**
 * What a message of the Assistant's chat becomes, and what its result means (split from `state.ts`, req-940): the
 * responder's `prepare` and `landed` of the base's conversation. It keeps one thing between them — the note the
 * running turn named, because main may leave it out and a rewrite goes into its comments.
 */
import { cancelledError } from '../../../shared/abort';
import type { ConversationRef, ModelAsk, ModelTurnParts, TurnResult } from '../../../shared/plugin-api/renderer';
import type { AskRequest } from '../shared/ask';
import { gatherFiles, partsOfTurn, type AskParts } from './ask-parts.js';
import type { AssistantShared } from './assistant-shared.js';
import type { MessageParts } from './message-parts.js';
import type { ProfileChoice } from './profile-picks.js';
import { askSkillsOf, type SkillChip } from './skill-chips.js';
import type { ThingMarks } from './thing-marks.js';
import type { AskOptions, AssistantPorts, AssistantTurnDetail } from './state.js';

type OwnData = Pick<AskOptions, 'selection' | 'answers' | 'again' | 'goOn' | 'apart' | 'errand' | 'typed'>;

export interface AskPreparerDeps {
  readonly ports: AssistantPorts;
  readonly shared: AssistantShared;
  readonly parts: MessageParts;
  readonly things: ThingMarks;
  /** The open chat's path; null for a new one. */
  chat(): string | null;
  /** Which new chat is open; null on a chat note. */
  newChat(): string | null;
}

export class AskPreparer {
  private sentNote: AskRequest['note'] = null;
  /** The chat the running turn went to and the effort level it carried. */
  private sentEffort: { readonly chat: Pick<ConversationRef, 'id' | 'newChat'>; readonly level: AskRequest['effort'] } | null = null;

  private sentProfile: { readonly chat: Pick<ConversationRef, 'id' | 'newChat'>; readonly choice: ProfileChoice } | null = null;

  /** The skills the running turn carried and its chat; given back when it does not land. */
  private sentSkills: { readonly chat: Pick<ConversationRef, 'id' | 'newChat'>; readonly chips: readonly SkillChip[] } | null = null;

  constructor(private readonly deps: AskPreparerDeps) {}

  async prepare(ask: ModelAsk): Promise<{ parts: ModelTurnParts; notice?: string; by?: string }> {
    const { ports, parts } = this.deps;
    const own = (ask.data ?? {}) as OwnData;
    const carried = this.carried(ask, own);
    // What stands there at Send counts, whatever he opens or switches while the files are read.
    const chat = this.chatRef();
    const picked = own.errand === undefined && own.apart !== true ? parts.skills.all() : [];
    const atSend = { ...this.request(ask, { carried, own }), ...this.about(ask, own) };
    const { extraFiles, skipped } = await gatherFiles(ports, carried);
    if (skipped.length > 0 && carried.note === null && extraFiles.length === 0 && carried.images.length === 0) {
      throw new Error('The attached files are no longer in the workspace.');
    }
    const request: AskRequest = { ...atSend, extraFiles };
    if (ask.signal.aborted) {
      throw cancelledError(); // stopped meanwhile: another message may be on its way already
    }
    if (own.errand === undefined) {
      // What waits in the composer is no part of an errand, nor of a message from elsewhere.
      if (own.apart !== true) {
        parts.sent();
      }
      this.sentSkills = { chat, chips: parts.skills.send(picked) };
    }
    this.sentNote = carried.note;
    this.sentEffort = { chat, level: request.effort };
    this.sentProfile = request.profile === undefined ? null : { chat, choice: { profile: request.profile, model: request.pickedModel ?? null } };
    const { parts: turn, notice } = await ports.turnParts(request);
    const said = [...skipped, ...(notice === undefined ? [] : [notice])];
    const by = own.errand === undefined ? ports.profiles?.shown(chat)?.name : undefined;
    return { parts: turn, ...(by === undefined ? {} : { by }), ...(said.length > 0 ? { notice: said.join(' ') } : {}) };
  }

  async landed(result: TurnResult): Promise<{ notice?: string }> {
    const { ports, parts } = this.deps;
    const { outcome } = result.detail as AssistantTurnDetail;
    const note = this.sentNote;
    if (this.sentSkills !== null && result.conversationId !== undefined) {
      parts.skills.landed(this.sentSkills.chat, result.conversationId);
    }
    this.sentSkills = null;
    if (this.sentEffort !== null) {
      ports.effort?.carried(this.sentEffort.chat, this.sentEffort.level);
    }
    if (this.sentProfile !== null) {
      ports.profiles?.carried(this.sentProfile.chat, this.sentProfile.choice);
    }
    const left = note === null ? undefined : result.refused?.find((one) => one.path === note.path);
    parts.refuse(left === undefined || ports.describeRefused === undefined ? null : { path: left.path, words: ports.describeRefused([left]) });
    if (outcome.kind === 'edit') {
      // A reply without tools that rewrites the document becomes a change in the note's comments (req-404, req-830), not
      // the confirmation dialog. Nothing was applied, so the turn records no outcome: its fence stays the proposal.
      const written = await ports.suggestChange({ vaultId: note?.vaultId ?? null, path: note?.path ?? parts.notePath() ?? '', after: outcome.after, why: outcome.summary });
      // D-284: a change the store refused is said under the answer, never read as "the text matches the note".
      if (written.refused !== null) {
        return { notice: written.refused.words };
      }
    }
    return {};
  }

  /** The question is over; one that was not answered gives its skills back with its words. */
  ended(sent: boolean): void {
    if (!sent && this.sentSkills !== null) {
      this.deps.parts.skills.giveBack(this.sentSkills.chips);
      this.sentSkills = null;
    }
  }

  private chatRef(): Pick<ConversationRef, 'id' | 'newChat'> {
    const newChat = this.deps.newChat();
    return { id: this.deps.chat(), ...(newChat === null ? {} : { newChat }) };
  }

  /** The turn the base host handed over, or the chips as they stand for a question the chat asks by itself. */
  private carried(ask: ModelAsk, own: OwnData): AskParts {
    const { parts } = this.deps;
    if (own.errand !== undefined) {
      // Its note, whatever the chips say; the base binds the text as the editor has it.
      const { path, vaultId } = own.errand;
      return { note: { path, body: '', vaultId }, files: [], scratch: [], images: [], selection: null, selectionIn: null };
    }
    return ask.turn === undefined
      ? parts.now(own.selection)
      : partsOfTurn(ask.turn, parts.scratchFiles());
  }

  private request(ask: ModelAsk, { carried, own }: { carried: AskParts; own: OwnData }): Omit<AskRequest, 'extraFiles'> {
    const { ports, shared, chat, parts } = this.deps;
    const effort = own.errand === undefined ? ports.effort?.waiting(this.chatRef()) : undefined;
    const profile = own.errand === undefined ? ports.profiles?.shown(this.chatRef()) : undefined;
    const skills = own.errand === undefined ? askSkillsOf(own.apart === true ? parts.skills.tried() : parts.skills.all()) : [];
    const typed = ask.turn === undefined ? own.typed : ask.turn.typed;
    const foreign = parts.foreignAmong([...carried.files, ...carried.images]);
    return {
      question: ask.text,
      note: carried.note,
      images: [...carried.images],
      chatPath: chat(),
      noteKey: ask.document,
      // The turn names its vaults (`askTurnParts`: every vault of the workspace in front).
      vaultIds: [],
      // Only what the chip shows: with nothing switched on in Settings it is hidden, and a remembered "on" must not ride unseen.
      web: shared.web() && shared.webAvailable() && profile?.web !== false,
      ...(profile === undefined ? {} : { profile: profile.profile, pickedModel: profile.model }),
      ...(effort === undefined ? {} : { effort }),
      ...(foreign.length > 0 ? { foreign: [...foreign] } : {}),
      ...(carried.selection !== null ? { selection: carried.selection, ...(carried.selectionIn === null ? {} : { selectionIn: carried.selectionIn }) } : {}),
      // req-810: what he answered from Pia's cards rides his turn; the message above is composed from it.
      ...(own.answers !== undefined && own.answers.length > 0 ? { answers: [...own.answers] } : {}),
      ...(typed === undefined ? {} : { typed }),
      ...(own.again === true ? { again: true as const } : {}),
      ...(own.goOn === true ? { goOn: true as const } : {}),
      ...(own.errand === undefined ? {} : { errand: own.errand }),
      ...(skills.length > 0 ? { skills } : {}),
    };
  }

  /** What the message is about beside its note, and the thing a new chat belongs to: the one it was opened for, else the one in front. */
  private about(ask: ModelAsk, own: OwnData): Pick<AskRequest, 'about' | 'things'> {
    const { things, chat } = this.deps;
    if (own.errand !== undefined) {
      return {};
    }
    const marks = own.apart === true ? things.ofChat() : things.all();
    const about = chat() !== null ? undefined : (ask.about ?? (ask.document === null && own.apart !== true ? things.inFront() : null) ?? undefined);
    return { ...(about === undefined ? {} : { about }), ...(marks.length === 0 ? {} : { things: marks.map(({ thing }) => thing) }) };
  }
}
