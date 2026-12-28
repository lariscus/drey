/**
 * The owner's message to the conversation on screen (split from `targets.ts`, req-940): what rides it is gathered, then
 * it is a turn of the base on the target's adapter (req-878, ADR-0133), so Stop can reach it at any point.
 */
import type { ContextBlock, ConversationRef, ConversationTarget, ConversationThread, TurnHandle, TurnResult } from '../../../../shared/plugin-api/renderer';
import { refusedNotice } from '../../../../shared/conversation';
import type { ConversationPanelApi } from '../panel-api';
import { sendBlocks, wholeParts, type TargetSendOptions } from './send-parts';
import type { Opening } from './openings';
import { wordsOf, type TargetState } from './target-state';
import { MODEL_TARGET } from './targets-model';

/** `crypto.randomUUID` in the app; a cheap fallback for test contexts. */
function uid(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

interface Message {
  readonly target: ConversationTarget;
  readonly text: string;
  readonly options: TargetSendOptions;
  /** The conversation takes the turn whole (`sendTurn`, SDK 1.174): main reads and judges its parts. */
  readonly whole: boolean;
  /** The chat it was sent in, as the move that led there (D-293). */
  readonly sentIn: Opening;
}

/** What was gathered for it: the vaults it may read, the blocks that ride as reference. */
interface Gathered {
  readonly vaults: readonly string[];
  readonly blocks: readonly ContextBlock[];
}

export class TargetSender {
  constructor(
    private readonly api: ConversationPanelApi,
    private readonly state: TargetState,
  ) {}

  /** False when it was not sent (no conversation, one that works, a Stop while it was prepared) or not taken. */
  async send(text: string, options: TargetSendOptions = {}): Promise<boolean> {
    const { state } = this;
    const target = state.onScreen();
    if (target === null || target.id === MODEL_TARGET || state.isBusy(target.id)) {
      return false;
    }
    state.refusals.delete(target.id);
    const sentIn = state.openings.at(target.id);
    state.load(target.id); // a chat not read yet is read first, so the message can name it
    state.begin(target.id, text);
    sentIn.underWay = true;
    try {
      const message: Message = { target, text, options, whole: target.sendTurn !== undefined, sentIn };
      const gathered = await this.prepare(message);
      if (gathered === null) {
        return false;
      }
      const conversation = sentIn.ref;
      const turn = this.start(message, conversation, gathered);
      return message.whole ? await this.takeWhole(message, conversation, turn) : await this.take(message, turn);
    } finally {
      sentIn.underWay = false;
      sentIn.unclear ||= sentIn.sent && sentIn.id === null;
      state.openings.adopt(state.openings.at(target.id)); // New chat meanwhile: it goes on with this one's words
      // req-883 (review): the chat never stays busy, whatever the gathering or the turn did.
      state.end(target.id);
      if (!state.openings.isCurrent(sentIn) && sentIn.id !== null && state.openings.at(target.id).id === sentIn.id) {
        void state.readAgain(target.id); // he left that chat and came back to it while the turn ran
      }
    }
  }

  /**
   * No time limit on preparing; Stop ends it at any point before the turn starts, and nothing is sent (null). So does a
   * move to another of the target's chats (D-293): the target is there then, so the composer keeps his words for the
   * chat he wrote them in, and the wait for that one, which may never open, holds up no other.
   */
  private async prepare(message: Message): Promise<Gathered | null> {
    const { state } = this;
    const { id } = message.target;
    const stopper = new AbortController();
    state.preparing.set(id, stopper);
    state.notify();
    const stopped = new Promise<never>((_resolve, reject) => stopper.signal.addEventListener('abort', () => reject(new Error('stopped')), { once: true }));
    stopped.catch(() => undefined);
    const left = message.sentIn.left.then(() => null);
    try {
      const gathered = await Promise.race([this.gather(message, stopper.signal, stopped), left]);
      if (gathered !== null && state.openings.isCurrent(message.sentIn)) {
        return gathered;
      }
      state.refusals.set(id, this.api.i18n.t('conversation.target.left'));
      return null;
    } catch (error) {
      if (stopper.signal.aborted) {
        return null;
      }
      const current = state.threads.get(id);
      if (!message.whole || current === undefined) {
        throw error;
      }
      if (state.openings.isCurrent(message.sentIn)) {
        state.show(id, { ...current, error: { title: wordsOf(error), lines: [] } });
      } else {
        state.refusals.set(id, wordsOf(error));
      }
      return null;
    } finally {
      stopper.abort(); // what still gathers for nobody ends
      state.preparing.delete(id);
    }
  }

  /**
   * The vaults of the workspace in front are the turn's scope (never left out, which a target reads as "every vault";
   * the Vault chip that chose among them was removed, owner 2026-12-20), and the chips the composer named gather.
   */
  private async gather(message: Message, signal: AbortSignal, stopped: Promise<never>): Promise<Gathered> {
    const { conversations } = this.api;
    const { target, text, options, whole, sentIn } = message;
    const chips = options.chips ?? [];
    await Promise.race([sentIn.arriving, stopped]); // until then the target may still be in the chat he left
    const conversation = sentIn.ref;
    const blocksOf = (): readonly ContextBlock[] | Promise<readonly ContextBlock[]> =>
      whole ? [] : sendBlocks(this.api, { responderId: target.id, conversation, text, on: [], signal }, chips, options);
    // Review of 95f3e3f18: a turn taken whole needs its vaults — an unreadable registry fails it, said in the thread.
    const [vaults, blocks] = await Promise.race([Promise.all([conversations.turnVaults({ strict: whole }), blocksOf()]), stopped]);
    return { vaults, blocks };
  }

  /** The turn names the chat it was sent in (`conversation`); the target, asked later, holds it to that. */
  private start({ target, text, options, whole, sentIn }: Message, conversation: ConversationRef, { vaults, blocks }: Gathered): TurnHandle {
    const { state } = this;
    const attachments = options.attachments ?? [];
    const parts = whole ? wholeParts(options) : { ...(blocks.length === 0 ? {} : { blocks: [...blocks] }), ...(attachments.length === 0 ? {} : { attachments: [...attachments] }) };
    sentIn.sent = true;
    const handle = this.api.conversations.startTurn(target.id, { turnId: uid(), conversation, text, vaults, ...(options.typed === undefined ? {} : { typed: options.typed }), ...parts });
    state.turns.set(target.id, handle);
    if (whole) {
      state.working.set(target.id, ''); // the conversation runs the turn now: its `live()` holds his words too
    }
    state.notify();
    return handle;
  }

  /** The end of a turn the conversation ran itself: its thread says what came of it; false when it did not take it. */
  private async takeWhole({ target, options, sentIn }: Message, sentAs: ConversationRef, turn: TurnHandle): Promise<boolean> {
    const { state } = this;
    const { openings } = state;
    const result = await turn.result;
    const taken = threadOf(result);
    if (taken !== undefined) {
      options.landed?.(taken.id);
    }
    // Not taken: the target says what is open now, which is the chat it was sent in only while that is on screen.
    const answered = openings.asks(taken === undefined ? openings.at(target.id) : sentIn, taken !== undefined || openings.isCurrent(sentIn));
    const thread = taken ?? (await state.byId(target.id)?.thread());
    if (result.error !== undefined && (!openings.isCurrent(sentIn) || (thread !== undefined && thread.newChat !== sentAs.newChat))) {
      state.refusals.set(target.id, result.error); // another of its chats is open now, which cannot say it
    }
    if (thread !== undefined && answered(thread)) {
      state.show(target.id, thread);
    }
    return taken !== undefined;
  }

  /**
   * The end of a turn through `send`: its thread, with what main left out of the message said under it; false when the
   * target did not take it (or Stop came before), so the words go back to its chat's draft.
   */
  private async take({ target, options, sentIn }: Message, turn: TurnHandle): Promise<boolean> {
    const { i18n } = this.api;
    const { state } = this;
    const result = await turn.result;
    const taken = threadOf(result);
    if (result.error !== undefined && taken === undefined && !state.openings.isCurrent(sentIn)) {
      state.refusals.set(target.id, result.error);
      return false;
    }
    if (taken !== undefined) {
      options.landed?.(taken.id);
    }
    await state.run(
      target.id,
      async (now) => {
        if (result.error !== undefined && taken === undefined) {
          throw new Error(result.error);
        }
        const thread = taken ?? (await now.thread());
        // Milestone 857's later change: never dropped unsaid.
        const left = result.refused === undefined ? '' : refusedNotice(result.refused, (key, params) => i18n.t(key, params));
        return left === '' ? thread : { ...thread, notice: [thread.notice, left].filter((line) => line !== undefined && line !== '').join(' ') };
      },
      taken === undefined ? state.openings.at(target.id) : sentIn,
      taken !== undefined || state.openings.isCurrent(sentIn),
    );
    return taken !== undefined;
  }
}

function threadOf(result: TurnResult): ConversationThread | undefined {
  return result.detail as ConversationThread | undefined;
}
