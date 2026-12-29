/**
 * The base host's conversation target controller (req-938): which registered conversation the base host talks to, and
 * that conversation's thread. A message goes out with the vaults of the workspace in front (`turnVaults`; the Vault
 * chip was removed, owner 2026-12-20), and with the blocks of the providers on the composer's chips; a conversation that takes the turn whole (`sendTurn`, SDK 1.174: the Assistant's chat, req-945 B2)
 * gets its parts named, and main reads and judges them. What it keeps: `target-state.ts`; the targets' own changes: `target-watch.ts`; a message: `target-send.ts`.
 */
import type {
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

/** What the controller reads beside the plugin API: the targets. */
type TargetParts = Pick<ConversationHostParts, 'targets'>;

export function createTargetController(api: ConversationPanelApi, parts: TargetParts): TargetController {
  return new HostTargets(api, parts);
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

  select(id: string): void {
    const { state } = this;
    if (id !== MODEL_TARGET && state.byId(id) === null) {
      return;
    }
    this.wanted.forget();
    state.active = id;
    state.load(id);
    state.notify();
  }

  request(id: string): void {
    if (id === MODEL_TARGET || this.state.byId(id) !== null) {
      this.select(id);
    } else {
      this.wanted.wait(id);
    }
  }

  dayHolder(): string | null {
    const all = this.state.all();
    return (all.find(({ id }) => id === PIA_TARGET) ?? all.find((target) => target.responder !== undefined))?.id ?? null;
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
    return this.active()?.composer ?? null;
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

  async newThread(): Promise<void> {
    if (this.state.active !== MODEL_TARGET) {
      await this.openNew(this.state.active);
    }
  }

  async openNew(id: string): Promise<void> {
    const { state } = this;
    const target = state.byId(id);
    if (target === null || (target.responder !== undefined && state.isRunning(id))) {
      return;
    }
    this.show(id);
    const opening = state.move(id, 'new');
    const arrived = opening.arrive(state.run(id, (one) => one.newThread(), opening, true));
    state.notify();
    await arrived;
  }

  chat = (): ChatAt => this.state.openings.at(this.state.active);
  opened = (no: number): ChatAt | null => this.state.openings.byNumber(no);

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
    await this.openChat(this.state.active, threadId);
  }

  /** The chat `chat` is the one on screen from here on (D-293). */
  async openChat(id: string, chat: string): Promise<void> {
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
    if (target.open === undefined) {
      state.load(id);
      state.notify();
      return;
    }
    const opening = state.move(id, { chat });
    const arrived = opening.arrive(state.run(id, target.open.bind(target, chat), opening));
    state.notify();
    await arrived;
  }

  subscribe(listener: () => void): () => void {
    return this.state.subscribe(listener);
  }

  destroy(): void {
    this.offTargets();
    this.watch.destroy();
    this.state.clear();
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
      this.select(wanted);
    }
    state.notify();
  }
}
