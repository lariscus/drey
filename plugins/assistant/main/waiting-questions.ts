/**
 * The questions of Pia's that wait for the owner in his chats (`ctx.chats.waiting`, ADR-0223). Nothing of them is kept:
 * they are read from the chats, and one is over exactly when its card in the chat is. A question of an older chat without
 * the form stays in its chat: nobody could answer it elsewhere without reading on.
 */
import type { ChatNoteStore, ConversationMeta } from '../../../shared/conversation';
import type { OwnerChatWaiting } from '../../../shared/plugin-api';
import { draftOfQuestion } from '../shared/chat-question.js';
import { askingIn } from './away-message';

/** `updated` counts seconds: what was read in the second of the last write may miss the next one. */
const SETTLED_MS = 2000;

interface Known {
  readonly updated: string;
  readonly waiting: readonly OwnerChatWaiting[];
}

export class WaitingQuestions {
  private known = new Map<string, Known>();

  constructor(private readonly store: Pick<ChatNoteStore, 'list' | 'read'>) {}

  /** Of all chats of the workspace in front, the newest first. */
  async list(): Promise<readonly OwnerChatWaiting[]> {
    const chats = await this.store.list();
    const there = new Set(chats.map(({ id }) => id));
    this.known = new Map([...this.known].filter(([id]) => there.has(id)));
    const waiting: OwnerChatWaiting[] = [];
    for (const chat of chats) {
      waiting.push(...(await this.inChat(chat)));
    }
    return waiting;
  }

  /** The note was written, by Drey or by somebody else. */
  forget(chat: string): void {
    this.known.delete(chat);
  }

  private async inChat({ id, title, updated }: ConversationMeta): Promise<readonly OwnerChatWaiting[]> {
    const known = this.known.get(id);
    if (known !== undefined && known.updated === updated) {
      return known.waiting.map((one) => ({ ...one, title }));
    }
    const readAt = Date.now();
    const view = await this.store.read(id).catch(() => null);
    const asking = view === null ? null : askingIn(view.turns);
    const at = asking?.at ?? null;
    const waiting = at === null ? [] : (asking?.meta.questions ?? []).flatMap((question): OwnerChatWaiting[] => {
      const { form } = question;
      return form === undefined ? [] : [{ chat: id, title, at, ask: { ...draftOfQuestion(question), question: question.q }, ...(form.returns === undefined ? {} : { returns: form.returns }) }];
    });
    if (view !== null && updated !== null && readAt - Date.parse(updated) > SETTLED_MS) {
      this.known.set(id, { updated, waiting });
    }
    return waiting;
  }
}
