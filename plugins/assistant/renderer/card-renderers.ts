/**
 * req-942 (SDK 1.167, ADR-0133): the Assistant's own rows as card renderers — drawn by this plugin wherever a
 * conversation's card names one, the base transcript holding the place. Each draws what the Assistant's own thread
 * draws today, from the same functions: the vault-context chip, the task block (a step of the steps fold), the
 * written-in-section line, the view a turn proposed, and the chat questions with their one Send and its busy
 * gate. The Details of an answer are the base's. A card's data is the renderer's own shape (`card-data.ts`), checked before it is drawn;
 * what a renderer keeps — a chip's fold, a view's choice, what he ticked — lives here for the session, and its
 * `version` tells the host to redraw.
 *
 * Review of req-942: every drawn card keeps the context of the thread that drew it. A chip, a view or a turn's
 * questions redraw and send through the newest context still on screen for their own key, and a Send through the one
 * it was drawn with — never through whichever card was drawn last elsewhere. A card that leaves lets go of its
 * context, and an open question card of its handle.
 */
import type { ConversationCard, ConversationCardContext, ConversationCardDrawn, ConversationCardRenderer, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { ChatNoteTurn } from '../shared/chat-note.js';
import { cardData } from './card-data.js';
import { ABILITY_RENDERER, AbilityCardViews, THING_RENDERER } from './ability-card.js';
import { MEMORY_RENDERER, MemoryRows } from './memory-row.js';
import { pageCardRenderer, PAGE_RENDERER } from './page-card.js';
import { PICTURE_RENDERER, pictureCardRenderer } from './picture-card.js';
import { createCardRows } from './card-rows.js';
import { createQuestionCards, type QuestionSink } from './chat-questions.js';
import { leftCardRenderer, LEFT_RENDERER } from './left-card.js';
import { taskListNode } from './task-block.js';
import { REPORT_RENDERER, type ReportCards } from './report-card.js';
import { createViewCards, type ViewChoice } from './view-card.js';
import { GO_ON_RENDERER, goOnCardRenderer } from './go-on-card.js';
import { webCardRenderer, WEB_RENDERER, type WebSwitch } from './web-card.js';
import { MODEL_CHAT } from '../shared/ask.js';

export type { ContextChipData, QuestionData, QuestionSendData, TaskBlockData, ViewProposalData, WrittenData } from './card-data.js';

export { MODEL_CHAT };
/** The targets whose cards the renderers draw beyond the plugin's own: the Assistant's own chat. */
const DRAWN_TARGETS: readonly string[] = [MODEL_CHAT];

/** The renderers' ids — this plugin's namespace (`assistant.`). */
export const CARD_RENDERER = {
  context: 'assistant.context-chip',
  tasks: 'assistant.task-block',
  written: 'assistant.written',
  view: 'assistant.view-proposal',
  question: 'assistant.question',
  send: 'assistant.question-send',
  web: WEB_RENDERER,
  page: PAGE_RENDERER,
  picture: PICTURE_RENDERER,
  goOn: GO_ON_RENDERER,
  left: LEFT_RENDERER,
  report: REPORT_RENDERER,
  ability: ABILITY_RENDERER,
  thing: THING_RENDERER,
  memory: MEMORY_RENDERER,
} as const;

/**
 * The contexts of the cards on screen, one per drawn node, under the key their state lives under (a chip's, a view's,
 * a turn's questions). A redraw that hands back the same node replaces its context, so nothing piles up.
 */
class CardContexts {
  private readonly byNode = new Map<HTMLElement, { readonly key: string; readonly context: ConversationCardContext }>();

  /** `node` stands for `key`, drawn by `context`; the returned function lets it go. */
  hold(key: string, context: ConversationCardContext, node: HTMLElement): () => void {
    const entry = { key, context };
    this.byNode.delete(node);
    this.byNode.set(node, entry);
    return () => {
      if (this.byNode.get(node) === entry) {
        this.byNode.delete(node);
      }
    };
  }

  /** The newest context still on screen for `key`; null when none is. */
  of(key: string): ConversationCardContext | null {
    let found: ConversationCardContext | null = null;
    for (const entry of this.byNode.values()) {
      if (entry.key === key) {
        found = entry.context;
      }
    }
    return found;
  }
}

/** Sends a turn's answers through `context` as the card's `answer` action. */
function sinkOf(context: ConversationCardContext): QuestionSink {
  return {
    // Review of req-943: an act that rejects did not send — what he ticked stays.
    send: async (text, answers) => {
      try {
        await context.act('answer', JSON.stringify({ text, answers }));
        return true;
      } catch {
        return false;
      }
    },
    busy: () => context.busy(),
  };
}

/** The renderers, over one plugin's session state. */
export function assistantCardRenderers(api: DreyPluginApi, web: WebSwitch, reports: ReportCards, viewChoices: Map<string, ViewChoice> = new Map()): ConversationCardRenderer[] {
  const contexts = new CardContexts();
  const rerender = (key: string): void => contexts.of(key)?.rerender();
  const open = new Set<string>();
  const rows = createCardRows(api, {
    isOpen: (key) => open.has(key),
    toggle: (key) => {
      if (!open.delete(key)) {
        open.add(key);
      }
      rerender(key);
    },
  });
  // Read again, the card no longer asks (`ConversationCard.asks`).
  const views = createViewCards(api, (key) => (rerender(key), void contexts.of(key)?.act('reread').catch(() => undefined)), viewChoices);
  const questions = createQuestionCards(api, {
    send: async (text, answers, id) => {
      const context = contexts.of(id);
      return context === null ? false : sinkOf(context).send(text, answers);
    },
    // Without a thread on screen to send through, the Send rests.
    busy: (id) => contexts.of(id)?.busy() ?? true,
    rerender,
  });
  /** A drawn node that keeps its context under `key` until it leaves; `leave` runs as it goes. */
  const held = (key: string, context: ConversationCardContext, node: HTMLElement, leave?: () => void): ConversationCardDrawn => {
    const release = contexts.hold(key, context, node);
    return {
      node,
      destroy: () => {
        release();
        leave?.();
      },
    };
  };
  /** A view card's entry: its node and what it depends on (the owner's choice). */
  const viewEntry = (card: ConversationCard): { readonly version: string; render(): HTMLElement } => {
    const data = cardData('view', card);
    const entry = views.entry(data.id, data.view);
    return entry.kind === 'custom' ? entry : { version: '', render: () => document.createElement('div') };
  };
  return [
    {
      id: CARD_RENDERER.context,
      targets: DRAWN_TARGETS,
      version: (card) => String(open.has(cardData('context', card).key)),
      draw: (card, context) => {
        const data = cardData('context', card);
        const turn = { role: 'assistant', context: [...data.context], contextStatus: data.status } as unknown as ChatNoteTurn;
        return held(data.key, context, rows.contextChip(turn, 0, data.key));
      },
    },
    {
      id: CARD_RENDERER.tasks,
      targets: DRAWN_TARGETS,
      draw: (card) => {
        const data = cardData('tasks', card);
        return { node: taskListNode(api, data.records, data.truncated, data.filter ?? []) };
      },
    },
    {
      id: CARD_RENDERER.written,
      targets: DRAWN_TARGETS,
      draw: (card) => {
        const data = cardData('written', card);
        return { node: rows.written(data.section, data.phase) };
      },
    },
    {
      id: CARD_RENDERER.view,
      targets: DRAWN_TARGETS,
      version: (card) => viewEntry(card).version,
      draw: (card, context) => held(cardData('view', card).id, context, viewEntry(card).render()),
    },
    {
      id: CARD_RENDERER.question,
      targets: DRAWN_TARGETS,
      draw: (card, context) => {
        const data = cardData('question', card);
        const node = questions.card(data.group, data.questions, data.qi, data.state, data.answer);
        return held(data.group, context, node, () => questions.release(data.group, data.qi));
      },
    },
    {
      id: CARD_RENDERER.send,
      targets: DRAWN_TARGETS,
      version: (card) => {
        const data = cardData('send', card);
        return questions.sendVersion(data.group, data.questions);
      },
      draw: (card, context) => {
        const data = cardData('send', card);
        return held(data.group, context, questions.sendBar(data.group, data.questions, sinkOf(context)));
      },
    },
    webCardRenderer(api, DRAWN_TARGETS, web),
    pageCardRenderer(api, DRAWN_TARGETS),
    pictureCardRenderer(api, DRAWN_TARGETS),
    goOnCardRenderer(api, DRAWN_TARGETS),
    leftCardRenderer(api, DRAWN_TARGETS),
    reports.renderer(DRAWN_TARGETS),
    ...new AbilityCardViews(api).renderers(DRAWN_TARGETS),
    new MemoryRows(api).renderer(DRAWN_TARGETS),
  ];
}
