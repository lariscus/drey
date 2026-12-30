/**
 * Review of req-942: the data of the Assistant's card renderers, checked before it is drawn. A card's data comes from
 * whoever made the card; a shape a renderer does not draw throws here, and the host lets the card stand as its text.
 * The checks read what a renderer reads — deeper parts are read by the functions that draw them, inside the host's
 * guard; a view's layout is checked and clamped again by the host when it is kept (`viewProposals.keep`).
 */
import type { ConversationCard, SdkTaskRecord } from '../../../shared/plugin-api/renderer';
import type { PageBeside, PageSend, TabReleaseAsk, WebTabNeedKind } from '../../../shared/plugin-api/web-tabs';
import type { WaitingPicture } from '../../../shared/conversation';
import type { ChatAnswerMeta, ChatContextEntry, ChatContextStatus, ChatQuestionMeta, ChatViewMeta } from '../shared/chat-note.js';
import type { CardState } from './chat-questions.js';
import type { LeftBeside } from './comment-count.js';
import type { AbilityCardData } from './ability-card.js';
import type { MemoryRowData } from './memory-row.js';
import type { ThingRef } from '../shared/ability-card.js';
import type { ReportCardData } from './report-card.js';

/** The data of each renderer's card (`ConversationCard.render.data`). */
export interface ContextChipData {
  readonly key: string;
  readonly context: readonly ChatContextEntry[];
  readonly status: ChatContextStatus | null;
}
export interface TaskBlockData {
  readonly records: readonly SdkTaskRecord[];
  readonly truncated: number;
  readonly filter?: readonly string[];
}
export interface WrittenData {
  readonly section: string;
  readonly phase: 'running' | 'done';
}
export interface ViewProposalData {
  readonly id: string;
  readonly view: ChatViewMeta;
}
export interface QuestionData {
  readonly group: string;
  readonly questions: readonly ChatQuestionMeta[];
  readonly qi: number;
  readonly state: CardState;
  readonly answer?: ChatAnswerMeta;
}
export interface QuestionSendData {
  readonly group: string;
  readonly questions: readonly ChatQuestionMeta[];
}
export interface WebCardData {
  /** The answer did more than read: it stays when the question goes out again. */
  readonly keep: boolean;
}
/** The picture that waits, and the id its answer names. */
export type PictureCardData = WaitingPicture;
export interface PageCardData {
  /** The id of what waits. */
  readonly need: string;
  readonly kind: WebTabNeedKind;
  readonly site: string;
  /** With `send`. */
  readonly send?: PageSend;
  /** With `release`. */
  readonly release?: TabReleaseAsk;
}
/** `error`: why the model failed; absent: the tool rounds were used up. */
export interface GoOnData {
  readonly error?: string;
}
export type LeftCardData = LeftBeside;
type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isIndex = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every(isString);
const listOf = <T>(value: unknown, item: (one: unknown) => one is T): value is T[] => Array.isArray(value) && value.every(item);

const isContextEntry = (value: unknown): value is ChatContextEntry =>
  isObject(value) && isString(value['path']) && isString(value['heading']) && typeof value['line'] === 'number' && (value['vault'] === undefined || isString(value['vault']));
const STATUS_KINDS = new Set(['empty', 'unavailable', 'disabled', 'unregistered', 'error']);
const isStatus = (value: unknown): value is ChatContextStatus =>
  isObject(value) && STATUS_KINDS.has(String(value['kind'])) && (value['kind'] !== 'error' || isString(value['message']));
const isTask = (value: unknown): value is SdkTaskRecord =>
  isObject(value) && isString(value['path']) && isString(value['text']) && typeof value['done'] === 'boolean' && typeof value['line'] === 'number' && isStrings(value['tags']);
const isQuestion = (value: unknown): value is ChatQuestionMeta =>
  isObject(value) && isString(value['q']) && isStrings(value['options']) && (value['recommended'] === undefined || isIndex(value['recommended'])) && (value['form'] === undefined || (isObject(value['form']) && isStrings(value['form']['reasons'])));
const isAnswer = (value: unknown): value is ChatAnswerMeta =>
  isObject(value) && isString(value['q']) && Array.isArray(value['ticks']) && value['ticks'].every(isIndex) && (value['own'] === undefined || isString(value['own']));
const NEEDS = new Set(['check', 'sign-in', 'refused', 'taken', 'asked', 'signed-in', 'send', 'release']);
const isField = (value: unknown): value is PageSend['fields'][number] => isObject(value) && isString(value['label']) && isString(value['value']) && typeof value['typed'] === 'boolean';
const isBeside = (value: unknown): value is PageBeside => isObject(value) && isString(value['label']) && isString(value['value']);
const isTextOrNone = (value: unknown): boolean => value === undefined || isString(value);
const isSend = (value: unknown): value is PageSend =>
  isObject(value) && listOf(value['fields'], isField) && (value['button'] === null || isString(value['button'])) && isTextOrNone(value['buttonName']) && isTextOrNone(value['to']) && (value['opens'] === undefined || (isObject(value['opens']) && isString(value['opens']['address']) && isTextOrNone(value['opens']['label']))) && (value['also'] === undefined || listOf(value['also'], isBeside));
const isRelease = (value: unknown): value is TabReleaseAsk => isObject(value) && isString(value['title']) && isString(value['reason']) && (value['port'] === undefined || isIndex(value['port'])) && (value['network'] === undefined || value['network'] === true);
const CARD_STATES = new Set(['open', 'answered', 'closed']);

/** Each renderer's check: the data as its shape, or null where it is not. */
const CHECKS = {
  context: (d: Fields): d is Fields & ContextChipData => isString(d['key']) && listOf(d['context'], isContextEntry) && (d['status'] === null || isStatus(d['status'])),
  tasks: (d: Fields): d is Fields & TaskBlockData => listOf(d['records'], isTask) && isIndex(d['truncated']) && (d['filter'] === undefined || isStrings(d['filter'])),
  written: (d: Fields): d is Fields & WrittenData => isString(d['section']) && (d['phase'] === 'running' || d['phase'] === 'done'),
  view: (d: Fields): d is Fields & ViewProposalData =>
    isString(d['id']) && isObject(d['view']) && isString(d['view']['label']) && isObject(d['view']['plan']) && Array.isArray(d['view']['plan']['columns']),
  question: (d: Fields): d is Fields & QuestionData =>
    isString(d['group']) && listOf(d['questions'], isQuestion) && isIndex(d['qi']) && d['qi'] < (d['questions'] as unknown[]).length && CARD_STATES.has(String(d['state'])) && (d['answer'] === undefined || isAnswer(d['answer'])),
  web: (d: Fields): d is Fields & WebCardData => typeof d['keep'] === 'boolean',
  page: (d: Fields): d is Fields & PageCardData => isString(d['need']) && NEEDS.has(String(d['kind'])) && isString(d['site']) && (d['kind'] !== 'send' || isSend(d['send'])) && (d['kind'] !== 'release' || isRelease(d['release'])),
  picture: (d: Fields): d is Fields & PictureCardData =>
    ['id', 'picture', 'page', 'site', 'caption', 'note'].every((name) => isString(d[name])) && ['author', 'licence', 'heading'].every((name) => d[name] === undefined || isString(d[name])),
  goOn: (d: Fields): d is Fields & GoOnData => d['error'] === undefined || isString(d['error']),
  left: (d: Fields): d is Fields & LeftCardData => isString(d['path']) && isIndex(d['proposals']) && isIndex(d['questions']) && isIndex(d['comments']),
  report: (d: Fields): d is Fields & ReportCardData =>
    isString(d['chat']) && typeof d['offered'] === 'boolean' && isObject(d['at']) && (isString(d['at']['id']) || (isIndex(d['at']['turn']) && isString(d['at']['text']))) &&
    (d['filed'] === undefined || (isObject(d['filed']) && isString(d['filed']['vaultId']) && isString(d['filed']['path']))),
  ability: (d: Fields): d is Fields & AbilityCardData =>
    isString(d['chat']) && isObject(d['card']) && isString(d['card']['state']) && isObject(d['card']['ask']) && isString(d['card']['ask']['id']) && isString(d['card']['ask']['title']) && isString(d['card']['ask']['source']) && isObject(d['card']['ask']['args']) && isStrings(d['card']['ask']['foreign']),
  thing: (d: Fields): d is Fields & ThingRef => isString(d['ability']) && isString(d['id']),
  memory: (d: Fields): d is Fields & MemoryRowData =>
    isString(d['chat']) && isObject(d['entry']) && isString(d['entry']['id']) && isString(d['entry']['state']) && isTextOrNone(d['entry']['text']) && (d['entry']['old'] === undefined || (isObject(d['entry']['old']) && isString(d['entry']['old']['text']))),
  send: (d: Fields): d is Fields & QuestionSendData => isString(d['group']) && listOf(d['questions'], isQuestion) && (d['questions'] as unknown[]).length > 0,
} as const;

export type CardDataKind = keyof typeof CHECKS;
type DataOf = {
  context: ContextChipData;
  tasks: TaskBlockData;
  written: WrittenData;
  view: ViewProposalData;
  question: QuestionData;
  send: QuestionSendData;
  web: WebCardData;
  page: PageCardData;
  picture: PictureCardData;
  goOn: GoOnData;
  left: LeftCardData;
  report: ReportCardData;
  ability: AbilityCardData;
  thing: ThingRef;
  memory: MemoryRowData;
};

/** The card's data as renderer `kind` draws it; throws where it is not that shape (the host then shows the text). */
export function cardData<K extends CardDataKind>(kind: K, card: ConversationCard): DataOf[K] {
  const data = card.render?.data;
  if (!isObject(data) || !(CHECKS[kind] as (d: Fields) => boolean)(data)) {
    throw new Error(`card "${card.id}" does not carry ${kind} data`);
  }
  return data as unknown as DataOf[K];
}
