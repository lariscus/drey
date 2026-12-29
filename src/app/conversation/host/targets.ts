/**
 * The base host's conversation target controller (req-938): which registered conversation the base host talks to, and
 * that conversation's thread. A message goes out with the vaults of the workspace in front (`turnVaults`; the Vault
 * chip was removed, owner 2026-12-20), and with the blocks of the providers on the composer's chips; a conversation that takes the turn whole (`sendTurn`, SDK 1.174: the Assistant's chat, req-945 B2)
 * gets its parts named, and main reads and judges them. What it keeps: `target-state.ts`; the targets' own changes: `target-watch.ts`; a message: `target-send.ts`.
 */
import type {
  ConversationCard,
  ConversationCommand,
  ConversationComposer,
  ConversationTarget,
  ConversationThread,
  ConversationThreadMeta,
} from '../../../../shared/plugin-api/renderer';
import type { ConversationHostParts } from '../conversation-parts.service';
import type { ConversationPanelApi } from '../panel-api';
import type { TargetSendOptions } from './send-parts';
import type { ChatAt, ListedChats, TargetController } from './target-controller';
import { TargetSender } from './target-send';
import { TargetState } from './target-state';
import { WantedTarget } from './target-wanted';
import { TargetWatch } from './target-watch';
import { MODEL_TARGET, PIA_TARGET } from './targets-model';

export type { TargetSendOptions } from './send-parts';
export type { ListedChats, TargetController } from './target-controller';

/** What the controller reads beside the plugin API: the targets, and the composer parts of one. */
type TargetParts = Pick<ConversationHostParts, 'targets' | 'partsOf'>;

export function createTargetController(api: ConversationPanelApi, parts: TargetParts): TargetController {
  return new HostTargets(api, parts);
}

const ignored = (): void => undefined;

/** The call that turns `target` to `topic`; null where it is on it, or takes none. */
function turnOf(target: ConversationTarget, topic: string | undefined): (() => Promise<ConversationThread>) | null {
  return topic !== undefined && target.setTopic !== undefined && target.topic?.() !== topic ? target.setTopic.bind(target, topic) : null;
}

class HostTargets implements TargetController {
  private readonly state: TargetState;
  private readonly watch: TargetWatch;
  private readonly sender: TargetSender;
  private readonly offTargets: () => void;
  private readonly wanted = new WantedTarget();

  constructor(
    api: ConversationPanelApi,
    private readonly parts: TargetParts,
  ) {
    this.state = new TargetState(api.i18n, () => parts.targets());
    this.watch = new TargetWatch(this.state);
    this.sender = new TargetSender(api, this.state);
    this.offTargets = api.conversations.onTargetsChange(() => this.targetsChanged());
    this.watch.follow();
  }

  activeId(): string {
    return this.state.active;
  }

  active(): ConversationTarget | null {
    return this.state.onScreen();
  }

  select(id: string, wantedTopic?: string, fresh = false): void {
    const { state } = this;
    const target = id === MODEL_TARGET ? null : state.byId(id);
    if (id !== MODEL_TARGET && target === null) {
      return;
    }
    this.wanted.forget();
    state.active = id;
    const topic = wantedTopic ?? target?.dayTopic;
    if (topic !== undefined && target?.setTopic !== undefined && (fresh || target.topic?.() !== topic)) {
      void state.turnTo(id, topic, target.setTopic.bind(target, topic));
    } else {
      state.load(id);
    }
    state.notify();
  }

  request(id: string, topic?: string, fresh = false): void {
    if (id === MODEL_TARGET || this.state.byId(id) !== null) {
      this.select(id, topic, fresh);
    } else {
      this.wanted.wait({ id, fresh, ...(topic === undefined ? {} : { topic }) });
    }
  }

  topic(): string | null {
    return this.active()?.topic?.() ?? null;
  }

  dayHolder(): string | null {
    const all = this.state.all();
    return (all.find(({ id }) => id === PIA_TARGET) ?? all.find((target) => target.responder !== undefined) ?? all.find((target) => target.dayTopic !== undefined))?.id ?? null;
  }

  anyAttention(): boolean {
    return this.state.all().some((target) => target.needsAttention?.() === true);
  }

  lookedAt(): void {
    const target = this.active();
    if (target !== null && this.state.threads.has(target.id) && target.needsAttention?.() === true) {
      target.seen?.();
    }
  }

  thread(): ConversationThread | null {
    return this.state.shown();
  }

  busy(): boolean {
    return this.state.isBusy(this.state.active);
  }

  busyOn = (id: string): boolean => this.state.isBusy(id);

  busySince(): number | null {
    return this.state.busySince(this.state.active);
  }

  noticeDismiss(): (() => void) | null {
    const { state } = this;
    const target = this.busy() ? null : this.active();
    if (target?.dismissNotice === undefined) {
      return null;
    }
    return () => {
      state.refusals.delete(target.id);
      void state.exclusive(target.id, (t) => t.dismissNotice?.() ?? t.thread());
    };
  }

  messageActions(): boolean {
    return this.active()?.actOnMessage !== undefined;
  }

  async actMessage(messageId: string, actionId: string): Promise<void> {
    const target = this.active();
    if (target?.running !== undefined && this.busy()) {
      // A conversation that runs its turns itself says what a button may do meanwhile (*Insert*); its thread stands.
      await target.actOnMessage?.(messageId, actionId).catch(() => undefined);
      return;
    }
    await this.state.exclusive(this.state.active, (t) => t.actOnMessage?.(messageId, actionId) ?? t.thread());
  }

  stoppable(): boolean {
    return this.state.stoppable(this.state.active);
  }

  stop(): void {
    this.state.stop(this.state.active);
  }

  side(): ConversationComposer | null {
    const target = this.active();
    return target === null ? null : this.parts.partsOf(target);
  }

  choices(): ConversationCard | null {
    return this.state.threads.get(this.state.active)?.messages.at(-1)?.cards?.find((card) => card.kind === 'choices') ?? null;
  }

  send(text: string, options?: TargetSendOptions): Promise<boolean> {
    return this.sender.send(text, options);
  }

  async act(cardId: string, actionId: string, text?: string): Promise<void> {
    let refused: { readonly error: unknown } | null = null;
    await this.state.exclusive(this.state.active, (target) =>
      target.responder === undefined
        ? target.act(cardId, actionId, text)
        : // Review of req-943: an answer that did not go out rejects, so its Send keeps what he ticked; the thread says why.
          target.act(cardId, actionId, text).catch((error: unknown) => {
            refused = { error };
            return target.thread();
          }),
    );
    if (refused !== null) {
      throw (refused as { readonly error: unknown }).error;
    }
  }

  async openLine(id: string): Promise<void> {
    await this.active()?.act(id, 'open').catch(() => undefined); // a view that could not open has nothing to tell the thread
  }

  async newThread(): Promise<void> {
    if (this.state.active !== MODEL_TARGET) {
      await this.openNew(this.state.active);
    }
  }

  async openNew(id: string, topic?: string): Promise<void> {
    const { state } = this;
    const target = state.byId(id);
    if (target === null || (target.responder !== undefined && state.isRunning(id))) {
      return;
    }
    this.show(id);
    const turn = turnOf(target, topic);
    const opening = state.move(id, 'new', topic);
    const begin = (): Promise<void> => state.run(id, (one) => one.newThread(), opening, true);
    const there = turn === null ? begin() : turn().then(ignored, ignored).then(() => (state.openings.isCurrent(opening) ? begin() : undefined));
    const arrived = opening.arrive(there);
    state.notify();
    await arrived;
  }

  chat = (): ChatAt => this.state.openings.at(this.state.active);
  opened = (no: number): ChatAt | null => this.state.openings.byNumber(no);

  commands(): readonly ConversationCommand[] {
    return (this.busy() ? null : this.active())?.commands?.() ?? [];
  }

  async runCommand(commandId: string): Promise<void> {
    const target = this.active();
    if (target?.runCommand !== undefined) {
      await this.state.exclusive(target.id, (t) => t.runCommand!(commandId));
    }
  }

  async history(): Promise<readonly ConversationThreadMeta[]> {
    return (await this.active()?.history?.()) ?? [];
  }

  async chats(): Promise<readonly ListedChats[]> {
    const out: ListedChats[] = [];
    for (const target of this.state.all()) {
      if (target.chats !== undefined) {
        out.push(await target.chats().then((chats) => ({ target, chats }), () => ({ target, chats: [], failed: true })));
      }
    }
    return out;
  }

  async openThread(threadId: string): Promise<void> {
    await this.openChat(this.state.active, undefined, threadId);
  }

  /**
   * req-693: a target's chat from the one chat list. A topic the target is not on is turned to first, then the one
   * session is opened; awaited in order, so the topic's newest never replaces the one asked for, nor is it drawn.
   */
  async openChat(id: string, topic: string | undefined, threadId: string | null): Promise<void> {
    const { state } = this;
    const target = id === MODEL_TARGET ? null : state.byId(id);
    if (target === null) {
      return;
    }
    this.show(id);
    if (target.responder !== undefined && state.holds(id)) {
      state.notify(); // a general chat stays where its turn runs (SDK 1.174)
      return;
    }
    const turn = turnOf(target, topic);
    if (threadId !== null && target.open !== undefined) {
      await this.openNamed(target, threadId, turn);
    } else if (turn !== null) {
      const turned = state.turnTo(id, topic!, turn);
      state.notify();
      await turned;
    } else {
      state.load(id);
      state.notify();
    }
  }

  subscribe(listener: () => void): () => void {
    return this.state.subscribe(listener);
  }

  destroy(): void {
    this.offTargets();
    this.watch.destroy();
    this.state.clear();
  }

  /** The chat `chat` is the one on screen from here on (D-293), whatever the topic turned to first would show. */
  private async openNamed(target: ConversationTarget, chat: string, turn: (() => Promise<ConversationThread>) | null): Promise<void> {
    const { state } = this;
    const opening = state.move(target.id, { chat });
    const turned = turn?.().catch(() => undefined);
    const there = async (): Promise<void> => {
      await turned;
      if (state.openings.isCurrent(opening)) {
        // Else he went on meanwhile, and the target with him: opening this one now would take it back.
        await state.run(target.id, target.open!.bind(target, chat), opening);
      }
    };
    const arrived = opening.arrive(there());
    state.notify();
    await arrived;
  }

  /** On purpose: what was waited for and what was refused before are over. */
  private show(id: string): void {
    this.wanted.forget();
    this.state.active = id;
    this.state.refusals.delete(id);
  }

  private targetsChanged(): void {
    const { state } = this;
    this.watch.follow();
    if (state.active !== MODEL_TARGET && state.onScreen() === null) {
      // The target on screen went away (its plugin, the tickets vault): the model; the follower places the work again.
      state.active = MODEL_TARGET;
    }
    const wanted = this.wanted.take((id) => state.byId(id) !== null);
    if (wanted !== null) {
      this.select(wanted.id, wanted.topic, wanted.fresh);
    }
    state.notify();
  }
}
