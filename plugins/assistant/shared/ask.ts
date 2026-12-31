/**
 * The ask contract between the assistant panel (renderer) and the chat
 * engine (main), ADR-0048: one `AskRequest` with the note context
 * (nullable — the note chip can be deselected), reference-only extra
 * files, image paths, and the chat note to continue (`null` = create a
 * new one). There is NO `history` field any more — the engine replays
 * the full persisted chat note itself (the bug-10(b) resolution); the
 * old field and its interim validation (bug-10(a), milestone 23) are
 * deleted with it.
 *
 * Lives in the plugin's `shared/` like `chat-note.ts`: imported by both
 * of its consumers. Runtime-self-contained (type-only app-shared
 * imports).
 */
import { ATTACHMENT_TEXT_LIMIT, thingOfKey, truncateAttachmentText, type ThingRef } from '../../../shared/conversation';
import { parseErrandPlace, type ErrandPlace } from '../../../shared/errands/place';
import { isEffortLevel, type AskOutcome, type EffortLevel } from '../../../shared/llm';
import type { ChosenModel, ViewProposalFacts } from '../../../shared/plugin-api';
import { parseAnswers, type ChatAnswerMeta } from './chat-question.js';
import type { BackWork } from './own-answer.js';
import { chosenModelOf } from './profiles.js';
import { parseViewFacts } from './view-facts.js';

/** One file attached to an ask turn. `body` is the document text (LF). */
export interface AskFile {
  path: string;
  body: string;
  /**
   * Milestone 857's later change: `path` is the snapshot under `.drafts/` of the open unsaved tab named here — the name
   * the model may read again. The turn names the tab; the base reads its text from the editor at the send.
   */
  snapshotOf?: string;
  /**
   * The vault the file lives in. Set on the attached note of an open
   * vault tab — the model's edits are addressed to it (ADR-0071); absent
   * for a scratch tab and for reference files.
   */
  vaultId?: string;
  /** `body` is an open tab's with changes not saved yet; a prompt that only names the file says so. */
  edited?: true;
}

/**
 * One ask turn. `note: null` means the note chip is deselected: there is
 * no document to edit, so the turn is answer-only (the engine picks the
 * matching system prompt and ignores an `edit` reply) — a zero-context
 * standalone chat is legitimate now. `images` are vault-relative image
 * paths: they persist as attachment links in the note and ride the call
 * as vision parts when the provider supports them.
 */
/** Where the crew is for an ask from the model's chat (D-155): not set up, or running behind its own conversation. */
export type AskCrew = 'absent' | 'elsewhere';

/** The file a selection was made in: its path (vault-relative, or absolute outside the vaults) and its vault. */
export interface SelectionFile {
  path: string;
  vaultId?: string;
  /** M3 (review round 4): the tab was never saved (no vault, no path on disk); main admits such a selection only so marked. */
  unsaved?: true;
}

export interface AskRequest {
  question: string;
  /** The open note with its live buffer, or `null` when the chip is off. */
  note: AskFile | null;
  /** Reference-only attachments; never an edit target. */
  extraFiles: AskFile[];
  /** Vault-relative image paths attached to THIS turn. */
  images: string[];
  /**
   * ADR-0141: the vault main judged and read an image in (its stamp on the admitted attachment), by path; an image
   * without one is the active vault's.
   */
  imageVaults?: Readonly<Record<string, string>>;
  /** The chat note to continue, or `null` to start a new one. */
  chatPath: string | null;
  /**
   * The focused document's doc key (`vaultId::relativePath`) at send time —
   * the new chat's `note:` binding (req: the panel follows the active
   * document). Independent of the note chip: even a chat with the chip off
   * belongs to the workspace it was started in. `null` when nothing
   * text-shaped is focused or the tab carries no vaultId (scratch).
   */
  noteKey: string | null;
  /** ADR-0204: the thing of an ability a new chat belongs to, as its key. */
  about?: string;
  /** ADR-0204: the things the message carries: the chat's own and the one he looks at, as their marks showed. */
  things?: ThingRef[];
  /**
   * The vaults THIS turn reaches (`TurnRequest.vaults`, ADR-0071): every vault of the workspace in front — the Vault
   * chip that chose among them was removed (owner, 2026-12-20) — or none (a reply in a thread, a review pass, a remote
   * turn). Registry-filtered main-side; ids of removed vaults drop out there. A window's ask leaves it empty: its turn
   * names the vaults (`askTurnParts`).
   */
  vaultIds: string[];
  /**
   * The Web chip (milestone 79): whether this turn may reach outside the
   * machine — `web_search`, `web_fetch` and the user's MCP servers, as far
   * as Settings switched them on. Off: none of them rides the call.
   */
  web: boolean;
  /**
   * The effort level the owner picked since this chat's last message, kept in the chat from this turn on; null takes
   * the kept one away. Absent: nothing was picked, the chat's own level or the default of the turn holds.
   */
  effort?: EffortLevel | null;
  /** The id of the profile the window showed for the chat; it answers, and the chat keeps it. Absent: the chat's own. */
  profile?: string;
  /** The model he picked for the chat, null for the one of the profile. Absent: the chat's own. */
  pickedModel?: ChosenModel | null;
  /**
   * The text selected in the open note, sent only while the composer's
   * selection chip showed (req-490). Rides the user message as a
   * `SELECTED SECTION` block and is quoted above the question in the
   * persisted turn. Absent when there was no chip.
   */
  selection?: string;
  /**
   * Third later change of milestone 858: the file the selection lies in (the tab it was made in, its vault), whatever
   * the note chip says — main judges the selection as text of that file. H-a: the ask main builds from a turn carries
   * the file main judged (the selection block's subject), which the chat note records (`meta.selection`).
   */
  selectionIn?: SelectionFile;
  /**
   * req-551, D-155: where the crew is for this ask. `absent`: the plugin is there, but its crew is not set
   * up. `elsewhere`: the crew runs, but this chat is the model's and has no board tools; the call then
   * carries `build` (req-684), which starts a build's analysis at once. Read in the renderer at send
   * time; unset = no plugin takes orders, and no crew tool is attached.
   */
  crew?: AskCrew;
  /**
   * The crew's own sentence for a request this chat cannot do (`editor.workAnswer()`). With it the call carries
   * `crew_request`, whose answer is this sentence, so a request for a ticket, a run or an errand never gets
   * invented work.
   */
  crewAnswer?: string;
  /** The plugin behind `crew` and `crewAnswer`: a profile that may not use it gets neither. */
  crewPlugin?: string;
  /**
   * req-746: what a proposed view may name now and this window's limits (`api.ui.viewProposals.facts()`), read in
   * the renderer at send time. Present: the call carries `propose_view`, its lists filled from these. Absent = not attached.
   */
  views?: ViewProposalFacts;
  /** ADR-0224: the window he wrote in, by its id in main. Absent: the answer opens nothing there. */
  window?: number;
  /**
   * req-699 (D5): the owner replied in a comment thread — the thread and the changes he rejected since the
   * last answer. Rides the user message as a `COMMENT REPLY` block after the question; the persisted turn
   * keeps the short question only.
   */
  reply?: string;
  /**
   * req-698 (D11): a review pass — the hand-over (`reviewHandOver`) rides the user message as its
   * `REVIEW HAND-OVER` block; the engine attaches the comment tools and leaves out every tool that changes text.
   * The persisted turn keeps the short question only. A pass runs in a new chat, so it carries no conversation.
   */
  review?: string;
  /** req-698: the name the call's comments are signed with (the review profile's label). Absent: Pia. */
  author?: string;
  /**
   * ADR-0152: what this message carries of text from others that no path tells: the web page an attached picture and
   * description come from. It only ever adds to what the conversation read.
   */
  foreign?: string[];
  /**
   * req-810: what the owner answered from Pia's question cards. It rides his turn's meta comment (so the cards
   * show what he answered) and the call is told which of her questions he answered; his message holds the
   * answers under each question, whatever wrote it. Absent when he typed freely.
   */
  answers?: ChatAnswerMeta[];
  /** What of the question he typed himself (`TurnRequest.typed`): only that counts as his words for the memory. */
  typed?: true | string;
  /** ADR-0215: he wrote it on a page outside Drey. Main alone sets it, by the turn's mark. */
  away?: true;
  /** ADR-0227: no message of his: the agents he had sent out are back, and she answers by herself. Main alone sets it. */
  back?: BackWork;
  /** ADR-0181: the skills he put on this message; their text goes along with it. */
  skills?: AskSkill[];
  /** The question of the last answer once more, now with the web, while that answer stays: what it did must not be done twice. */
  again?: true;
  /** The tool rounds of the last answer were used up, and the owner pressed *Continue*: the work goes on from there. */
  goOn?: true;
  /**
   * ADR-0176: the errand of the attached note he pressed. The turn does this one thing and may write its result at that
   * place. `seen`: he read the whole line in the dialog a folder with text from others asks for.
   */
  errand?: ErrandStarted;
}

export type ErrandStarted = ErrandPlace & { readonly seen?: true };

/** req-878 (ADR-0133): the Assistant's model as a responder — the id its turn is registered under in main. */
export const ASSISTANT_RESPONDER_ID = 'assistant';

/** The Assistant's own chat as a conversation target (req-943): its card renderers name it, and main answers for it (D-293). */
export const MODEL_CHAT = 'assistant.chat';

/**
 * The persisted text of a turn asked about a selection: the selection as a
 * Markdown blockquote above the question, so the chat note reads on its own
 * and a later replay carries what the question was about. The `> ` prefix
 * also keeps a selected `## User` line or code fence from being parsed as
 * chat-note structure.
 */
export function quoteSelection(selection: string, question: string): string {
  const text = selection.replace(/\r\n/g, '\n').trim();
  if (text === '') {
    return question;
  }
  const quote = text
    .split('\n')
    .map((line) => (line === '' ? '>' : `> ${line}`))
    .join('\n');
  return `${quote}\n\n${question}`;
}

/** Everything the renderer's `ask` port can come back with. */
export type AssistantOutcome = AskOutcome;

/**
 * Pictures on one message: Anthropic refuses a request with more than 100, and the tools of an answer may add 16. The
 * composer says so when it is reached.
 */
export const MAX_IMAGES = 84;
/** The pictures of a turn up to which pages of a scan are added: they go to a model without tools, and its window is small. */
export const MAX_WITH_SCANS = 4;

/**
 * Per-file body cap (~25k tokens): enough for any real note, small enough
 * that a mis-added file cannot blow a local model's context window. The
 * note body itself is never truncated — it is the edit target.
 */
export const MAX_FILE_CHARS = ATTACHMENT_TEXT_LIMIT;

/** Marks a truncated body so the model (and the user) can tell — the base's one rule (`truncateAttachmentText`). */
export function truncateFileBody(body: string): string {
  return truncateAttachmentText(body);
}

/**
 * Strict payload check for the main `ask` handler. The renderer always
 * sends a well-formed `AskRequest`, so reaching a throw means a version
 * mismatch or a corrupted payload — both deserve a visible error card,
 * not a silently degraded answer (the bug-10 rule).
 */
/** A skill the owner put on the message; `draft`: the text its file has now, tried before it is in use. */
export interface AskSkill {
  readonly vaultId: string;
  readonly path: string;
  readonly draft?: true;
}

/** The skills a payload carries; what is no skill is dropped. */
function parseAskSkills(raw: unknown): AskSkill[] {
  const list = Array.isArray(raw) ? (raw as unknown[]) : [];
  return list.flatMap((item): AskSkill[] => {
    const { vaultId, path, draft } = (item ?? {}) as Record<string, unknown>;
    return typeof vaultId === 'string' && vaultId !== '' && typeof path === 'string' && path !== '' ? [{ vaultId, path, ...(draft === true ? { draft } : {}) }] : [];
  });
}

/** The things a payload carries; what is none is dropped. */
function parseThings(raw: unknown): ThingRef[] {
  const list = Array.isArray(raw) ? (raw as unknown[]) : [];
  return list.flatMap((item): ThingRef[] => {
    const { ability, id } = (item ?? {}) as Record<string, unknown>;
    return typeof ability === 'string' && ability !== '' && typeof id === 'string' && id !== '' ? [{ ability, id }] : [];
  });
}

export function parseAskPayload(payload: unknown): {
  request: AskRequest;
  taskId?: string;
} {
  const shape = (payload ?? {}) as Record<string, unknown>;
  const { question, note, extraFiles, images, chatPath, noteKey, vaultIds, web, selection, crew, crewAnswer, reply, review, author, model, taskId } = shape;
  const answers = isAnswers(shape['answers']) ? parseAnswers(shape['answers']) : undefined;
  const foreign = Array.isArray(shape['foreign']) ? shape['foreign'].filter((source): source is string => typeof source === 'string' && source !== '') : [];
  const views = parseViewFacts(shape['views']);
  const skills = parseAskSkills(shape['skills']);
  const things = parseThings(shape['things']);
  const about = typeof shape['about'] === 'string' && thingOfKey(shape['about']) !== null ? shape['about'] : undefined;
  const errand = parseErrandPlace(shape['errand']);
  if (shape['errand'] !== undefined && errand === null) {
    throw new Error('malformed ask payload: errand must name a line of a note');
  }
  if (typeof question !== 'string') {
    throw new Error('malformed ask payload');
  }
  if (note !== null && !isAskFile(note)) {
    throw new Error('malformed ask payload: note must be { path, body } or null');
  }
  if (!Array.isArray(extraFiles) || !extraFiles.every(isAskFile)) {
    throw new Error('malformed ask payload: extraFiles must be an array of { path, body }');
  }
  if (!Array.isArray(images) || !images.every((p): p is string => typeof p === 'string')) {
    throw new Error('malformed ask payload: images must be an array of vault paths');
  }
  if (chatPath !== null && typeof chatPath !== 'string') {
    throw new Error('malformed ask payload: chatPath must be a path or null');
  }
  if (noteKey !== undefined && noteKey !== null && typeof noteKey !== 'string') {
    throw new Error('malformed ask payload: noteKey must be a doc key or null');
  }
  if (vaultIds !== undefined && !isVaultIdList(vaultIds)) {
    throw new Error('malformed ask payload: vaultIds must be an array of vault ids');
  }
  if (selection !== undefined && typeof selection !== 'string') {
    throw new Error('malformed ask payload: selection must be a string');
  }
  return {
    request: {
      question,
      note: note === null ? null : (note as AskFile),
      extraFiles: extraFiles as AskFile[],
      images: images as string[],
      chatPath,
      noteKey: noteKey === undefined ? null : (noteKey as string | null),
      vaultIds: vaultIds === undefined ? [] : (vaultIds as string[]),
      web: web === true,
      ...(shape['effort'] === null || isEffortLevel(shape['effort']) ? { effort: shape['effort'] } : {}),
      ...(typeof shape['profile'] === 'string' && shape['profile'] !== '' ? { profile: shape['profile'] } : {}),
      ...(shape['pickedModel'] === null ? { pickedModel: null } : chosenModelOf(shape['pickedModel']) === undefined ? {} : { pickedModel: chosenModelOf(shape['pickedModel']) }),
      ...(typeof selection === 'string' && selection.trim() !== '' ? { selection } : {}),
      ...(crew === 'absent' || crew === 'elsewhere' ? { crew } : {}),
      ...(typeof crewAnswer === 'string' && crewAnswer.trim() !== '' ? { crewAnswer } : {}),
      ...(typeof shape['crewPlugin'] === 'string' ? { crewPlugin: shape['crewPlugin'] } : {}),
      ...(typeof reply === 'string' && reply.trim() !== '' ? { reply } : {}),
      ...(typeof review === 'string' && review.trim() !== '' ? { review } : {}),
      ...(typeof author === 'string' && author.trim() !== '' ? { author: author.trim() } : {}),
      ...(typeof model === 'string' && model.trim() !== '' ? { model: model.trim() } : {}),
      ...(foreign.length > 0 ? { foreign } : {}),
      ...(answers !== undefined ? { answers } : {}),
      ...(shape['typed'] === true || typeof shape['typed'] === 'string' ? { typed: shape['typed'] } : {}),
      ...(shape['again'] === true ? { again: true as const } : {}),
      ...(shape['goOn'] === true ? { goOn: true as const } : {}),
      ...(views !== undefined ? { views } : {}),
      ...(typeof shape['window'] === 'number' ? { window: shape['window'] } : {}),
      ...(skills.length > 0 ? { skills } : {}),
      ...(about === undefined ? {} : { about }),
      ...(things.length > 0 ? { things } : {}),
      ...(errand === null ? {} : { errand: { ...errand, ...((shape['errand'] as { seen?: unknown }).seen === true ? { seen: true as const } : {}) } }),
    },
    ...(typeof taskId === 'string' ? { taskId } : {}),
  };
}

/** req-810: the answers a payload carries are a plain list of `{ q, ticks, own }` — anything else is dropped, never sent on. */
function isAnswers(value: unknown): value is unknown[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        !Array.isArray(item) &&
        typeof (item as { q?: unknown }).q === 'string' &&
        Array.isArray((item as { ticks?: unknown }).ticks) &&
        ((item as { own?: unknown }).own === undefined || typeof (item as { own?: unknown }).own === 'string'),
    )
  );
}

/** A custom selection is a plain string array (absent is fine — not every scope carries one). */
function isVaultIdList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((id): id is string => typeof id === 'string' && id.trim() !== '')
  );
}

function isAskFile(value: unknown): value is AskFile {
  const file = value as { path?: unknown; body?: unknown; vaultId?: unknown } | null;
  return (
    !!file &&
    typeof file === 'object' &&
    typeof file.path === 'string' &&
    typeof file.body === 'string' &&
    (file.vaultId === undefined || typeof file.vaultId === 'string')
  );
}
