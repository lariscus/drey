/**
 * The Assistant's own cards of an answer (req-962: the `cards` of its conversation; the words, the steps and the usage
 * line are the base's): what it was given from the vault, a task list among the steps, the sections it wrote, the view
 * it proposed, its questions, what it left beside a note. Pure; the cards are drawn by `card-renderers.ts`.
 */
import type { ConversationCard, DreyPluginApi, ModelTurn, ModelTurnCards } from '../../../shared/plugin-api/renderer';
import { firstLine } from '../../../shared/conversation';
import type { ChatNoteTurn } from '../shared/chat-note.js';
import { OPEN_TOOL_NAME, openedIn } from '../shared/open.js';
import { CARD_RENDERER, type ContextChipData, type QuestionData, type QuestionSendData, type TaskBlockData, type ViewProposalData, type WrittenData } from './card-renderers.js';
import type { CardState } from './chat-questions.js';
import { baseName } from './dom.js';
import { abilityCards, newsCards } from './ability-card.js';
import { memoryCards } from './memory-row.js';
import { leftCards } from './left-card.js';
import { reportCards, savable, saveCards, SAVE_ACTION } from './report-card.js';
import { webCard } from './web-card.js';
import { goOnCard } from './go-on-card.js';
import { TASKS_LIST_TOOL, parseTasksResult, taskFilterLabelParts } from './tool-format.js';

function contextCards({ id, turn }: ModelTurn): ConversationCard[] {
  if (turn.context.length === 0 && turn.contextStatus === null) {
    return [];
  }
  const data: ContextChipData = { key: `${id}:ctx`, context: turn.context, status: turn.contextStatus };
  return [{ id: `${id}.ctx`, kind: 'card', text: '', asks: false, render: { renderer: CARD_RENDERER.context, data } }];
}

/** A `tasks_list` call with its result as the task block's card, or null (then the plain rows show). */
function taskCard(turn: ChatNoteTurn, i: number, key: string): ConversationCard | null {
  const entry = turn.tool[i];
  if (entry === undefined || entry.kind !== 'call' || entry.name !== TASKS_LIST_TOOL) {
    return null;
  }
  const result = turn.tool.find((e) => e.kind === 'result' && e.id === entry.id);
  if (result?.kind !== 'result') {
    return null;
  }
  const { records, truncated } = parseTasksResult(result.content);
  // A filtered query may match nothing: the provider's exact empty marker is an empty block, not a fallback to rows.
  if (records.length === 0 && truncated === 0 && result.content.trim() !== 'No tasks found.') {
    console.warn(`[assistant] tasks_list result did not parse to records (first 120 chars): ${result.content.slice(0, 120)}`);
    return null;
  }
  const args = typeof entry.arguments === 'string' ? entry.arguments : JSON.stringify(entry.arguments ?? {});
  const data: TaskBlockData = { records, truncated, filter: taskFilterLabelParts(args) };
  return { id: `${key}.c${i}`, kind: 'card', text: firstLine(result.content), asks: false, render: { renderer: CARD_RENDERER.tasks, data } };
}

function taskCards({ id, turn }: ModelTurn): Record<number, ConversationCard> {
  const cards: Record<number, ConversationCard> = {};
  turn.tool.forEach((_entry, i) => {
    const card = taskCard(turn, i, id);
    if (card !== null) {
      cards[i] = card;
    }
  });
  return cards;
}

function writtenCard(key: string, name: string): ConversationCard {
  const data: WrittenData = { section: name, phase: 'done' };
  return { id: key, kind: 'card', text: name, asks: false, render: { renderer: CARD_RENDERER.written, data } };
}

/** One row per section the turn wrote; a change kept as a step, and a new note, have the base's line instead. */
function writtenCards({ id, turn }: ModelTurn): ConversationCard[] {
  return turn.tool.flatMap((entry, i) =>
    entry.kind === 'written' && entry.step === undefined && entry.record === undefined && entry.created !== true ? (entry.sections.length > 0 ? entry.sections : ['']).map((section, s) => writtenCard(`${id}.w${i}.${s}`, section === '' ? baseName(entry.path) : section)) : [],
  );
}

/** The question cards of a turn (req-810): a card each, and the one Send while no message of his follows. */
function questionCards({ id, turn, next }: ModelTurn): ConversationCard[] {
  const questions = turn.meta.questions;
  if (questions === undefined) {
    return [];
  }
  const answers = next?.role === 'user' ? (next.meta.answers ?? []) : [];
  const cards = questions.map((question, qi): ConversationCard => {
    const answer = answers.find((entry) => entry.q === question.q);
    const state: CardState = next === undefined ? 'open' : answer !== undefined ? 'answered' : 'closed';
    const data: QuestionData = { group: id, questions, qi, state, ...(answer !== undefined ? { answer } : {}) };
    return { id: `${id}.q${qi}`, kind: 'card', text: question.q, asks: state === 'open', render: { renderer: CARD_RENDERER.question, data } };
  });
  if (next === undefined) {
    const data: QuestionSendData = { group: id, questions };
    cards.push({ id: `${id}.qsend`, kind: 'card', text: '', asks: true, render: { renderer: CARD_RENDERER.send, data } });
  }
  return cards;
}

function viewCards({ id, chat, turn }: ModelTurn, decided: ViewDecided): ConversationCard[] {
  const view = turn.meta.view;
  if (view === undefined) {
    return [];
  }
  const data: ViewProposalData = { id: `${chat}|${id}`, view };
  return [{ id: `${id}.view`, kind: 'card', text: view.label, asks: !decided(data.id), render: { renderer: CARD_RENDERER.view, data } }];
}

/** A grey line for each thing `open` brought up (ADR-0224). It says what happened and opens nothing again. */
function openedLines(t: DreyPluginApi['i18n']['t'], { id, turn }: ModelTurn): ConversationCard[] {
  const calls = new Set(turn.tool.flatMap((entry) => (entry.kind === 'call' && entry.name === OPEN_TOOL_NAME ? [entry.id] : [])));
  return turn.tool.flatMap((entry, at): ConversationCard[] => {
    const name = entry.kind === 'result' && calls.has(entry.id) ? openedIn(entry.content) : null;
    return name === null ? [] : [{ id: `${id}.open${at}`, kind: 'card', text: '', asks: false, line: true, icon: 'arrow-right', title: t('assistant.open.line', { name }) }];
  });
}

/** Whether he kept or discarded the view of that card. */
export type ViewDecided = (id: string) => boolean;

/** Below the last answer only: an older one's question is not what he asks any more. */
function webCards({ id, turn, next }: ModelTurn): ConversationCard[] {
  return turn.meta.needsWeb === true && next === undefined ? [webCard(id, turn)] : [];
}

/** Below the last answer only: an older one was already followed by something else. */
function goOnCards({ id, turn, next }: ModelTurn): ConversationCard[] {
  const { roundsUsedUp, brokeOff } = turn.meta;
  return (roundsUsedUp === true || brokeOff !== undefined) && next === undefined ? [goOnCard(id, brokeOff)] : [];
}

/** The Assistant's cards of one answer. */
export function turnCards(t: DreyPluginApi['i18n']['t'], at: ModelTurn, decided: ViewDecided = () => false): ModelTurnCards {
  return { before: [...contextCards(at), ...newsCards(at)], steps: taskCards(at), written: writtenCards(at), under: [...openedLines(t, at), ...memoryCards(at), ...abilityCards(at), ...reportCards(at), ...viewCards(at, decided), ...questionCards(at), ...webCards(at), ...goOnCards(at), ...leftCards(at), ...saveCards(at)], actions: savable(at) ? [{ id: SAVE_ACTION, label: t('assistant.report.save'), icon: 'save' }] : [] };
}
