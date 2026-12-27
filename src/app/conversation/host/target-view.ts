/**
 * The thread of a conversation target (E13-5; req-448): the persona's chat
 * and every other target's drawn by the SAME base transcript as the
 * Assistant's own chat (`api.ui.createTranscript`, ADR-0110, `look: 'chat'`)
 * -- 15/24 text, the 90ch measure, quiet rows, flat cards, details on hover
 * -- so the two can never look different. This file only maps a target's
 * messages to the transcript's generic entries; plain DOM over the
 * controller, nothing here knows what a target is (ADR-0044 rule 2).
 */
import type { ConversationMessage, TranscriptEntry } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';
import { createDecisionCard } from './decision-card';
import { el } from './dom';
import { createHandOverCards, handOverRow } from './hand-over-card';
import { linkNodes, refreshLinks } from './rich-text';
import { createRenderedCards } from './rendered-card';
import { messageEntries, type ThreadCards } from './target-message';
import { linesFold } from './target-lines';
import { createTargetQuestions } from './target-question';
import type { TargetController } from './targets';
import { MODEL_TARGET } from './targets-model';
import { WORKING_TICK_MS, workingLine } from './working-line';

export interface TargetThreadView {
  readonly node: HTMLElement;
  /** The answer cards above the composer. */
  readonly tray: HTMLElement;
  render(): void;
  /** The panel goes: the editor is no longer listened to, and the working line's clock stops (review of req-941). */
  destroy(): void;
}

/**
 * Review of req-943 (later change): the rules the thread and its tray show by — the panel's, read on every redraw (the
 * working tick, a renderer, a document change, a card's own), so the panel never writes `hidden` after them.
 */
export interface ThreadVisibility {
  readonly thread?: () => boolean;
  readonly tray?: () => boolean;
}

/**
 * Review of req-943: whether the thread shows is the view's alone to write (`node.hidden`). By default it shows while a
 * target, not the model, is active; the Assistant's own chat passes the panel's rule (`createModelChat` `show`).
 */
export function createTargetThread(api: ConversationPanelApi, targets: TargetController, visibility: ThreadVisibility = {}): TargetThreadView {
  const visible = visibility.thread ?? ((): boolean => targets.activeId() !== MODEL_TARGET);
  const node = document.createElement('div');
  node.className = 'assistant-thread target-thread';
  const transcript = api.ui.createTranscript({ inline: (text) => linkNodes(api, text), look: 'chat' });
  node.appendChild(transcript.element);
  const decision = createDecisionCard(api, targets, visibility.tray);
  /** req-686: a build line is drawn as the proposal card of the order it started. */
  const handOverCards = createHandOverCards(api);
  /** req-899: the worker's questions on the one card; an open one keeps what he chose across redraws. */
  const questions = createTargetQuestions(api, targets);
  const cards: ThreadCards = { questions, rendered: createRenderedCards(api, targets, () => render()) };
  // req-942: a renderer that registers late, or goes with its plugin, changes how its cards are drawn.
  const stopRenderers = api.conversations.onCardRenderers(() => render());
  const stopLinks = api.links.onChange(() => refreshLinks(api, transcript.element));
  const tray = decision.node;
  // req-941 (SDK 1.166 `needs`): a button that needs an open note rests and wakes with the editor — only when which note
  // is open changes, never on a keystroke or a selection (review of req-941).
  const stopDocs = api.documents.onChange((event) => {
    if (
      (event.type === 'active-changed' || event.type === 'docs-changed') &&
      targets.thread()?.messages.some((message) => message.actions?.some((action) => action.needs !== undefined)) === true
    ) {
      render();
    }
  });
  /** D-180: the redraw that counts a quiet session's minutes on; null while no working line changes with time. */
  let workingTick: ReturnType<typeof setTimeout> | null = null;
  let render = (): void => undefined;
  const tickWorking = (ticking: boolean): void => {
    if (workingTick !== null) {
      clearTimeout(workingTick);
      workingTick = null;
    }
    if (ticking) {
      workingTick = setTimeout(() => render(), WORKING_TICK_MS);
    }
  };

  const entries = (): TranscriptEntry[] => {
    const thread = targets.thread();
    if (thread === null) {
      return [{ kind: 'custom', key: 'loading', version: 'loading', render: () => api.ui.state({ kind: 'loading', text: api.i18n.t('conversation.thread.loading') }) }];
    }
    const out: TranscriptEntry[] = [];
    const dismiss = targets.noticeDismiss();
    // Review of req-943: a notice the target can take away stands as its own line, also in an empty thread; one it
    // cannot stands in place of the empty line there, as before.
    const noticeLine = thread.notice !== undefined && (thread.messages.length > 0 || dismiss !== null);
    if (thread.messages.length === 0) {
      out.push({ kind: 'notice', key: 'empty', text: (noticeLine ? undefined : thread.notice) ?? thread.empty ?? api.i18n.t('conversation.thread.no_messages') });
    }
    // req-452 (board Transcript A): the engine's plain lines between two replies fold into one quiet summary line.
    let run: ConversationMessage[] = [];
    /** D-173: a run of lines holds one kind — a session's set-up, its tool calls, or engine events — each its own fold. */
    const kindOf = (message: ConversationMessage): string => (message.line?.setup === true ? 'setup' : message.line?.tool !== undefined ? 'tool' : 'event');
    const flush = (): void => {
      if (run.length > 0) {
        out.push(linesFold(api, targets, run));
        run = [];
      }
    };
    for (const message of thread.messages) {
      if (message.handOver !== undefined) {
        flush();
        out.push(handOverCards.entry(`card:${message.id}`, message.handOver.ref, message.handOver.note, () => handOverRow(api, message.text, message.handOver!.ref)));
        continue;
      }
      if (message.line !== undefined) {
        if (run.length > 0 && kindOf(run[0]!) !== kindOf(message)) {
          flush();
        }
        run.push(message);
        continue;
      }
      flush();
      out.push(...messageEntries(api, targets, cards, message));
    }
    flush();
    if (noticeLine && thread.notice !== undefined) {
      // SDK 1.166 (req-941): a notice the target can take away is one a click dismisses.
      out.push(dismiss === null ? { kind: 'notice', key: 'notice', tone: 'quiet', text: thread.notice } : { kind: 'notice', key: 'notice', text: thread.notice, dismiss });
    }
    if (thread.error !== undefined) {
      // SDK 1.168 (req-943): the thread's error line — a message error's shape — dismissed as the notice is.
      const text = [thread.error.title, ...thread.error.lines].join('\n');
      out.push({ kind: 'notice', key: 'error', tone: 'error', text, ...(dismiss !== null ? { dismiss } : {}) });
    }
    const working = targets.busy() ? null : workingLine(api.i18n, thread, Date.now());
    tickWorking(working?.ticking === true);
    if (targets.busy()) {
      // req-848: the turn's line takes this in; alone it reads *Thinking* with the clock.
      // req-941: the clock counts from when the work began, not from when the line first showed.
      const since = targets.busySince();
      out.push({ kind: 'notice', key: 'working', tone: 'working', text: api.i18n.t('transcript.turn.thinking'), ...(since !== null ? { since } : {}) });
    } else if (working !== null) {
      // D-173 (SDK 1.128): a session the thread streams is at work — the same working line, in the target's words;
      // D-180 (SDK 1.130): once it has been quiet a minute, how long.
      out.push({ kind: 'notice', key: 'working', tone: 'working', text: working.text });
    }
    return out;
  };

  render = (): void => {
    const shown = visible();
    node.hidden = !shown;
    if (shown) {
      transcript.update(entries());
      transcript.element.classList.toggle('is-full-addresses', targets.thread()?.messages.some(({ fullAddresses }) => fullAddresses === true) === true);
      // Review of req-942: what a plugin drew and is no longer in the thread is let go.
      cards.rendered.settle();
    } else {
      tickWorking(false);
    }
    // The Review tab's decision is offered on the Model's chat too.
    decision.render();
  };

  return {
    node,
    tray,
    render: () => render(),
    destroy: () => {
      stopDocs();
      stopRenderers();
      stopLinks();
      tickWorking(false);
      cards.rendered.destroy();
      // req-943: the transcript lets go too — its clock stops (req-854), as the Assistant's own thread did.
      transcript.dispose();
    },
  };
}
