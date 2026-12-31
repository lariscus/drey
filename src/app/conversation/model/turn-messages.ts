import {
  EDIT_PROPOSAL_MARKER,
  type ChatBuildMeta,
  type ChatNoteTurn,
  type ChatNoteView,
  type ChatPageMeta,
  type ChatTurnUsage,
  MODEL_ACTION,
  type ModelTurn,
  type StreamingTurn,
  isUnasked,
  newsSaid,
  unreadCard,
} from '../../../../shared/conversation';
import type { ManifestView } from '../../../../shared/llm';
import type { ConversationCard, ConversationMessage, ConversationMessageAction, ConversationUsage } from '../../../../shared/plugin-api/renderer';
import { OWN_TABS_SOURCE, readsOwnTabs } from '../../../../shared/web-tab-tools';
import type { Translate } from '../host';
import { changedNoteCards } from './changed-notes';
import { lookCards } from './look-cards';
import { cardsOf, liveCardsOf, type CardsHook, type DrawnCards, type LiveCardsHook } from './turn-cards';
import { streamSteps, turnSteps } from './turn-steps';
import { firstReadTurn } from './unread-above';

/*
 * A chat note's turns as conversation messages (req-943, in the base since req-962). A turn is one message, its id
 * `<chat>#t<index>` — the id the running turn already has (D-109), so what the owner unfolded while it streamed stays
 * unfolded. Where something stands between its steps and its answer (what it wrote, a build it started) the turn is two
 * messages around it: the head `<id>` and the answer `<id>.a`, the build line a `handOver` message between. The
 * responder's `before` cards open the turn as a message of their own (`<id>.ctx`).
 */

/** The index of the turn a message id names (`<chat>#t3`, `<chat>#t3.a`), or null. */
function turnIndexOf(messageId: string): number | null {
  const match = /#t(\d+)(?:\.[a-z]+)?$/.exec(messageId);
  return match === null ? null : Number(match[1]);
}

/** The owner's message that `messageId` names, or that the answer it names replied to; null = in no turn of this chat. */
export function questionAt(chat: string, turns: readonly ChatNoteTurn[], messageId: string): { readonly index: number; readonly turn: ChatNoteTurn } | null {
  let index = messageId.startsWith(`${chat}#t`) ? (turnIndexOf(messageId) ?? -1) : -1;
  if (index >= turns.length) {
    return null;
  }
  while (index >= 0 && turns[index]?.role !== 'user') {
    index -= 1;
  }
  const turn = turns[index];
  return turn === undefined ? null : { index, turn };
}

const ACTION_LABEL = { replay: 'conversation.turn.replay', retry: 'conversation.turn.retry', insert: 'conversation.turn.insert', copy: 'conversation.thread.copy' } as const;

function action(t: Translate, id: keyof typeof ACTION_LABEL, icon: string, extra: Partial<ConversationMessageAction> = {}): ConversationMessageAction {
  return { id, label: t(ACTION_LABEL[id]), icon, ...extra };
}

function stampOf(turn: ChatNoteTurn): { at?: string } {
  return turn.at !== null ? { at: turn.at } : {};
}

function userMessage(t: Translate, turn: ChatNoteTurn, id: string): ConversationMessage {
  const images = turn.attachments.flatMap((a) => (a.kind === 'image' ? [{ path: a.path, alt: a.alt === '' ? (a.path.split('/').pop() ?? a.path) : a.alt, title: a.path }] : []));
  return {
    id,
    role: 'user',
    text: turn.text,
    ...(images.length > 0 ? { images } : {}),
    ...(turn.meta.lessons !== undefined ? { given: turn.meta.lessons } : {}),
    // Replay (req-374): no confirmation — the question and everything after it leave the chat, the question goes back into the composer.
    actions: [action(t, MODEL_ACTION.replay, 'rotate-ccw'), action(t, MODEL_ACTION.copy, 'copy')],
    ...stampOf(turn),
  };
}

/** What opens an answer: its thinking, its steps, what it wrote. */
function headOf(t: Translate, { id, turn }: ModelTurn, cards: DrawnCards): ConversationMessage {
  const steps = turnSteps(t, turn, cards.steps);
  return {
    id,
    role: 'agent',
    text: '',
    ...(turn.thinking !== undefined && turn.thinking !== '' ? { thought: turn.thinking } : {}),
    ...(turn.meta.thinkingMs !== undefined ? { thinkingMs: turn.meta.thinkingMs } : {}),
    ...(steps !== null ? { steps } : {}),
    ...(turn.meta.skills !== undefined ? { skills: turn.meta.skills.map(({ name }) => name) } : {}),
    ...(cards.written.length > 0 ? { cards: cards.written } : {}),
    ...stampOf(turn),
  };
}

/** Directly under the words of an answer the output limit ended, so nobody takes it for whole. */
function cutLine(t: Translate, id: string, contextFull: boolean): ConversationCard {
  const title = t(contextFull ? 'conversation.turn.context_full' : 'conversation.turn.cut');
  return { id: `${id}.cut`, kind: 'card', text: '', line: true, icon: 'triangle-alert', title };
}

/** A page that was worked with is named once, as it stood at the end. */
function latestOf(pages: readonly ChatPageMeta[]): readonly ChatPageMeta[] {
  return pages.reduce<readonly ChatPageMeta[]>((kept, page) => {
    const before = kept.at(-1);
    if (page.via !== 'use' || page.state !== 'read' || before?.via === undefined || before.site !== page.site) {
      return [...kept, page];
    }
    return [...kept.slice(0, -1), page];
  }, []);
}

/** Which pages the answer read in a tab, and when: said by the program, for the model's own words prove nothing. */
function sourceLines(t: Translate, { id, turn }: ModelTurn): ConversationCard[] {
  return latestOf(turn.meta.pages ?? []).flatMap(({ state, at, title, site, own }, index) => {
    if (state !== 'read' || at === undefined) {
      return [];
    }
    const said = t(own === true ? 'conversation.turn.own_tab_source' : 'conversation.turn.page_source', { title: title === '' ? site : title, when: new Date(at) });
    const line = own === true && title !== '' ? `${said}\n${site}` : said;
    return [{ id: `${id}.page${index}`, kind: 'card' as const, text: '', line: true, icon: 'globe', title: line }];
  });
}

/** The turn's tokens as a message carries them: each number only where the provider reported it. */
function usageOf(usage: ChatTurnUsage, model: string | undefined, manifest: ManifestView | undefined): ConversationUsage {
  const { inputTokens: input, outputTokens: output, cacheReadTokens: cacheRead, cacheCreationTokens: cacheWrite, rounds } = usage;
  return {
    input,
    output,
    ...(cacheRead === undefined ? {} : { cacheRead }),
    ...(cacheWrite === undefined ? {} : { cacheWrite }),
    ...(rounds === undefined ? {} : { rounds }),
    ...(model === undefined ? {} : { model }),
    ...(manifest === undefined ? {} : { manifest }),
  };
}

/** The answer itself: its words with their buttons, the responder's cards under them, its tokens. */
function replyOf(t: Translate, { id, turn }: ModelTurn, cards: DrawnCards, manifest: ManifestView | undefined): Omit<ConversationMessage, 'id'> {
  const { model, durationMs, usage, back } = turn.meta;
  // An answer that only announces its edit chip says nothing the chip does not.
  const proposed = turn.tool.some((entry) => entry.kind === 'edit') && turn.text.startsWith(EDIT_PROPOSAL_MARKER);
  const text = proposed ? '' : turn.text;
  return {
    role: 'agent',
    text,
    ...(text !== '' ? { actions: [action(t, MODEL_ACTION.copy, 'copy'), ...(back === undefined ? [action(t, MODEL_ACTION.retry, 'rotate-ccw')] : []), action(t, MODEL_ACTION.insert, 'corner-down-left', { needs: 'open-note' }), ...cards.actions] } : {}),
    ...(model !== undefined ? { model } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    cards: [...(turn.meta.truncated === true ? [cutLine(t, id, turn.meta.contextFull === true)] : []), ...sourceLines(t, { id, chat: '', turn }), ...changedNoteCards({ id, chat: '', turn }), ...cards.under],
    ...(usage === undefined ? {} : { usage: usageOf(usage, model, manifest) }),
    ...(turn.meta.skills === undefined ? {} : { skillFiles: turn.meta.skills }),
    ...stampOf(turn),
  };
}

/** req-684: the build a turn started — the order's card where the tickets plugin draws one. */
function buildMessage(t: Translate, { id, turn }: ModelTurn, build: ChatBuildMeta): ConversationMessage {
  const words = build.note === undefined ? t('conversation.turn.build_order') : t('conversation.turn.build_note', { note: build.note });
  return { id: `${id}.build`, role: 'agent', text: `${words} · ${build.ticket}`, handOver: { ref: build.ticket, ...(build.note !== undefined ? { note: build.note } : {}) }, ...stampOf(turn) };
}

/** What nobody asked for: each report's row with its sentence under it. A note changed by hand may not tell them apart: then the rows come first. */
function newsMessages(t: Translate, { id, turn }: ModelTurn, rows: readonly ConversationCard[]): ConversationMessage[] {
  const said = newsSaid(turn.text, rows.length);
  const pairs = said.length === rows.length ? rows.map((row, at) => ({ cards: [row], text: said[at] ?? '' })) : [{ cards: rows, text: said.join('') }];
  return pairs.flatMap(({ cards, text }, at): ConversationMessage[] => [
    { id: `${id}.r${at}`, role: 'agent', text: '', cards, ...stampOf(turn) },
    { id: at === 0 ? id : `${id}.s${at}`, role: 'agent', text, plain: true, actions: [action(t, MODEL_ACTION.copy, 'copy')], ...stampOf(turn) },
  ]);
}

/** An answer as its messages: the cards before it, the head, the build line, the reply. */
function answerMessages(t: Translate, at: ModelTurn, manifest: ManifestView | undefined, hook: CardsHook | undefined): ConversationMessage[] {
  const drawn = cardsOf(hook, at);
  if (at.turn.meta.news !== undefined) {
    return newsMessages(t, at, drawn.before);
  }
  const cards = { ...drawn, written: [...lookCards(at), ...drawn.written] };
  const head = headOf(t, at, cards);
  const reply = replyOf(t, at, cards, manifest);
  const { build, profile } = at.turn.meta;
  const before: ConversationMessage[] = cards.before.length === 0 ? [] : [{ id: `${at.id}.ctx`, role: 'agent', text: '', cards: cards.before, ...stampOf(at.turn) }];
  const [first, ...rest]: ConversationMessage[] =
    cards.written.length === 0 && build === undefined
      ? [...before, { ...head, ...reply }]
      : [...before, head, ...(build === undefined ? [] : [buildMessage(t, at, build)]), { ...reply, id: `${at.id}.a` }];
  return [profile === undefined ? first! : { ...first!, by: profile }, ...rest];
}

/** A chat as its messages name it: `ids` opens their ids, the chat itself unless it began here (`ChatMessages.idsOf`). */
interface NamedChat {
  readonly chat: string;
  readonly ids: string;
}

/** Above the first message the model still reads; the name is the assistant's. */
function unreadLine(t: Translate, ids: string): ConversationMessage {
  return { id: `${ids}.unread`, role: 'agent', text: '', cards: [unreadCard(t('conversation.turn.unread_above'))] };
}

/** The chat note's turns as messages; one broken turn stands as an error message, never blanks the thread. */
export function turnMessages(t: Translate, named: string | NamedChat, view: Pick<ChatNoteView, 'turns' | 'manifests'>, hook?: CardsHook): ConversationMessage[] {
  const { chat, ids } = typeof named === 'string' ? { chat: named, ids: named } : named;
  const firstRead = firstReadTurn(view);
  return view.turns.flatMap((turn, index): ConversationMessage[] => {
    const line = index === firstRead ? [unreadLine(t, ids)] : [];
    const id = `${ids}#t${index}`;
    try {
      if (turn.role === 'user') {
        return [...line, userMessage(t, turn, id)];
      }
      const next = view.turns.slice(index + 1).find((later) => !isUnasked(later));
      const manifest = turn.at !== null ? view.manifests?.[turn.at] : undefined;
      return [...line, ...answerMessages(t, { id, chat, turn, ...(next === undefined ? {} : { next }) }, manifest, hook)];
    } catch (error) {
      console.warn(`turn ${index} of "${chat}" failed to render:`, error);
      return [{ id, role: 'agent', text: '', error: { title: t('conversation.turn.failed'), lines: [] } }];
    }
  });
}

/** The running turn: the owner's words until its note is read (D-106), and its stream. */
export interface RunningTurn {
  readonly question: string | null;
  readonly streaming: StreamingTurn | null;
  /** The profile that answers, where it is not the default one. */
  readonly by?: string | null;
}

/** The messages' chat while its note is not written yet. */
const NEW_CHAT = 'new';

/**
 * The running turn (`live()`): his question the moment it is sent (D-106) and her streamed thinking, steps and answer,
 * under the ids the turns will have once the note is re-read.
 */
function liveMessages(t: Translate, ids: string, next: number, running: RunningTurn & { readonly hook: LiveCardsHook | undefined }): ConversationMessage[] {
  const { question, streaming } = running;
  const out: ConversationMessage[] = [];
  let index = next;
  if (question !== null) {
    out.push({ id: `${ids}#t${index}`, role: 'user', text: question, streaming: true });
    index += 1;
  }
  if (streaming !== null) {
    const steps = streamSteps(t, streaming);
    const id = `${ids}#t${index}`;
    const cards = liveCardsOf(running.hook, { id, tools: streaming.tools });
    out.push({
      id,
      role: 'agent',
      ...(running.by == null ? {} : { by: running.by }),
      text: streaming.text,
      streaming: true,
      ...(streaming.reasoning !== '' ? { thought: streaming.reasoning } : {}),
      ...(steps !== null ? { steps } : {}),
      ...(cards.length > 0 ? { cards } : {}),
      ...(streaming.tools.some(({ name }) => readsOwnTabs(name)) ? { fullAddresses: true } : {}),
    });
  }
  return out;
}

/** The open chat's messages, made again only when the note was read again — never on a streamed delta. */
export class ChatMessages {
  private made: { readonly chat: string | null; readonly view: ChatNoteView; readonly messages: readonly ConversationMessage[] } | null = null;
  /** The chats that began here, with the ids their first turn was drawn under before they had a note. */
  private readonly begun = new Map<string, string>();

  constructor(
    private readonly t: Translate,
    private readonly hook: CardsHook | undefined,
    private readonly liveHook?: LiveCardsHook,
  ) {}

  /** What opens the ids of `chat`'s messages. They stay as first drawn, or what the owner unfolded would close as the note is written. */
  idsOf(chat: string | null): string {
    return chat === null ? `${NEW_CHAT}-${this.begun.size}` : (this.begun.get(chat) ?? chat);
  }

  /** The new chat got its note. */
  began(chat: string): void {
    if (!this.begun.has(chat)) {
      this.begun.set(chat, this.idsOf(null));
    }
  }

  /** The messages of `view`, the note of `chat`. */
  of(chat: string | null, view: ChatNoteView | null): readonly ConversationMessage[] {
    if (view === null) {
      return [];
    }
    if (this.made === null || this.made.chat !== chat || this.made.view !== view) {
      const messages = turnMessages(this.t, { chat: chat ?? NEW_CHAT, ids: this.idsOf(chat) }, view, this.hook);
      const readTabs = view.frontmatter.readForeign?.includes(OWN_TABS_SOURCE) === true;
      this.made = { chat, view, messages: readTabs ? messages.map((message) => ({ ...message, fullAddresses: true })) : messages };
    }
    return this.made.messages;
  }

  live(chat: string | null, view: ChatNoteView | null, running: RunningTurn): readonly ConversationMessage[] {
    return liveMessages(this.t, this.idsOf(chat), view?.turns.length ?? 0, { ...running, hook: this.liveHook });
  }
}
