/**
 * The chat-note format's constants and shapes (ADR-0048): what a conversation note under the chats folder holds,
 * read by `parse.ts` and written by `write.ts`. Owned by the base since req-877 (ADR-0133).
 */
import type { ManifestView } from '../../llm';
import type { AbilityAsk, AbilityDone, ChosenModel, MemoryAbout, MemoryChange, MemoryWords, ViewPlan } from '../../plugin-api';
import type { WebTabPage } from '../../plugin-api/web-tabs';
import type { TurnUsage } from '../conversation';
import type { ChatLessonMeta } from './chat-lesson.js';
import type { ChatSkillMeta } from './chat-skill.js';
import type { ChatNewsMeta } from './chat-news.js';
import type { ChatAnswerMeta, ChatQuestionMeta } from './chat-question.js';

/** The fence tag around persisted tool calls/results/edit outcomes. */
export const TOOL_FENCE_TAG = 'drey-tool';

/** The fence tag around one assistant turn's model thinking (req-371). */
export const THINKING_FENCE_TAG = 'drey-thinking';

/** The fence tag around one ask turn's vault-context citations (ADR-0072). */
export const CONTEXT_FENCE_TAG = 'drey-context';

/** Frontmatter `kind:` marking an assistant conversation note (ADR-0048). */
export const CHAT_KIND = 'chat';

/** Turn text standing in for "this turn proposed an edit" (the outcome line carries the result). */
export const EDIT_PROPOSAL_MARKER = '[Proposed a change to';

/** What one answered turn cost in tokens (req-349) — the conversation model's `TurnUsage`, as a chat note's meta comment holds it. */
export type ChatTurnUsage = TurnUsage;

/** The `<!-- drey: … -->` payload under an Assistant heading. */
export interface ChatTurnMeta {
  durationMs?: number;
  /** How long the model thought, first to last reasoning delta (req-423). */
  thinkingMs?: number;
  /** How long the turn's tools ran, first call's start to last call's end (req-423). */
  toolsMs?: number;
  model?: string;
  /** The name of the profile that answered, where it was not the default one: it stands above the answer. */
  profile?: string;
  usage?: ChatTurnUsage;
  /** The model reached its output limit, so the answer ends early; the transcript says so under it. */
  truncated?: true;
  /** Beside `truncated`: the model's context window ended the answer, not its output limit. */
  contextFull?: true;
  /** req-684: this turn started a build — the transcript draws one line with its ticket. */
  build?: ChatBuildMeta;
  /** req-746: this turn proposed a view the host accepted — the transcript draws its card. */
  view?: ChatViewMeta;
  /** req-810: the questions this turn asked on cards — the transcript draws a card under the answer for each. */
  questions?: ChatQuestionMeta[];
  /** The model reported that this answer lacked the web: the transcript draws the button that asks again with it. */
  needsWeb?: true;
  /** ADR-0177: the pages this turn read in a tab, by their call: the transcript draws their rows and the source line. */
  pages?: ChatPageMeta[];
  /** The tool rounds of this answer were used up: the transcript draws the button that goes on from it. */
  roundsUsedUp?: true;
  /** The model failed after tools had run, and why: the turn holds what they did, and the button goes on from it. */
  brokeOff?: string;
  /** req-810: what the owner answered from those cards — on his turn that follows them. */
  answers?: ChatAnswerMeta[];
  /** ADR-0166: what earlier work learned, as this turn was given it; written where it differs from the turn before, `[]` when it ended. */
  lessons?: ChatLessonMeta[];
  /** ADR-0181: the skills he put on his message; on an answer, every one whose text the model was given. */
  skills?: ChatSkillMeta[];
  /** ADR-0214: nobody asked for this turn: a plugin reported these, and its text is their sentences, a paragraph each. */
  news?: ChatNewsMeta[];
  /** ADR-0227: he wrote nothing for this answer: the agents of an earlier message were back. The order it answers. */
  back?: string;
  /**
   * Milestone 896: a model on this computer answered this turn from a *Local only* folder
   * (an attachment, a retrieved section, a tool read) or from an earlier turn that did. Such a turn is never replayed
   * to a model outside this computer, and its title is written by a local model only.
   */
  localOnly?: true;
  /**
   * Milestone 937 (H-a): on the owner's turn, the file the selection quoted into it came from
   * (`vault`: its vault id); `{}` when the file was not known. Judged like an attached note for replay and the mark.
   * M-a (review round 3): `'none'` stamps a new owner's turn that quotes no selection; absent = a turn from before.
   */
  selection?: ChatSelectionMeta | 'none';
  /** On the owner's turn: what of it he typed himself (`TurnRequest.typed`); absent = not known. */
  typed?: true | string;
  /** ADR-0215: the message of this turn, or the one it answers, came from a page outside Drey. */
  away?: true;
}

/** The file of a quoted selection: its vault-relative path and vault id; both absent = not known. */
export interface ChatSelectionMeta {
  readonly path?: string;
  readonly vault?: string;
}

/** What became of a page a call opened in a tab; `call`: the call's place among the turn's tool lines. The program writes it, never a model. */
export interface ChatPageMeta extends Omit<WebTabPage, 'need'> {
  readonly call: number;
}

/** req-684: a build a turn started: the analysis' ticket, and the note's file name (absent = a plain order). */
export interface ChatBuildMeta {
  readonly ticket: string;
  readonly note?: string;
}

/**
 * req-746: a view a turn proposed, as the host accepted it — the name, the layout clamped (what *Keep as view*
 * hands the host again) and the plan the card draws, and her one sentence for the card.
 */
export interface ChatViewMeta {
  readonly label: string;
  readonly layout: unknown;
  readonly plan: ViewPlan;
  readonly sentence?: string;
}

/** One attachment link in the link-only block at the end of a User turn. */
/**
 * ADR-0141: `vaultId` is the vault main judged and read the file in, so a replay judges the same file again. It rides
 * in the turn's meta comment as `attachmentVaults` (path → vault id), not in the link the owner reads; absent = a turn
 * from before, read in the active vault.
 */
export type ChatNoteAttachment =
  | { kind: 'note'; path: string; vaultId?: string }
  | { kind: 'image'; path: string; alt: string; vaultId?: string };

/**
 * One persisted tool line inside a ```drey-tool fence — exactly one of
 * `call` / `result` / `edit` per line. `arguments` keeps whatever the
 * line parsed to (object when it was written readable, raw string
 * otherwise); replay stringifies it back for `ChatToolCall.function`. `vault` is the id of the one vault the call worked
 * in; a call over several, one of a tool that knows no vault, and an older note have none. `folders`: where the files
 * lie that the result speaks of without naming them. `done`: what the ability whose tool it is said of the call.
 */
export type ChatToolEntry =
  | { kind: 'call'; id: string; name: string; arguments: unknown; vault?: string; folders?: readonly string[]; done?: AbilityDone }
  | { kind: 'result'; id: string; content: string }
  | { kind: 'edit'; path: string; applied: boolean; after?: string }
  /**
   * An ASSISTANT turn: the sections its tool calls changed in the note — the row *written*. With `step` the text before
   * is kept: the line under the answer names the note and its `places`, and takes the step back. With `record` it is a
   * drawing, and the version before lies in the change record beside it. `created`: the note is new with this turn. `name`:
   * what the line calls it where the file name says nothing (a skill's `SKILL.md`).
   */
  | { kind: 'written'; path: string; sections: string[]; vault?: string; step?: string; record?: string; places?: number; created?: true; name?: string }
  | ChatReportEntry
  | ChatCardEntry
  | ChatMemoryEntry;

/**
 * An ASSISTANT turn: a report the owner decides the place of (`report.ts`). `open`: it waits, and `text` holds it;
 * `filed`: it is the note `path`; `kept`: it stands in the answer.
 */
export interface ChatReportEntry {
  readonly kind: 'report';
  readonly id: string;
  readonly vault: string;
  readonly path: string;
  readonly state: 'open' | 'filed' | 'kept';
  readonly text?: string;
}

/**
 * An ASSISTANT turn: a call that waits for the owner's click (`card.ts`). `running`: he clicked, and nobody has said yet
 * what came of it; read after a restart it may have been done. `unsure`: that is known to stay so. `answer`: what the
 * model may read of it, once it ran.
 */
export interface ChatCardEntry {
  readonly kind: 'card';
  readonly ask: AbilityAsk;
  readonly state: 'open' | 'running' | 'done' | 'failed' | 'unsure' | 'declined';
  readonly answer?: string;
  readonly done?: AbilityDone;
}

/**
 * An ASSISTANT turn: something Pia keeps, or no longer keeps, in her memory (`memory.ts`, ADR-0208). `kept`: it is done
 * and `change` takes it back; `undone`: he took it back; `open`: it waits for his click; `declined`: he let it go.
 */
export interface ChatMemoryEntry {
  readonly kind: 'memory';
  readonly id: string;
  readonly state: 'kept' | 'undone' | 'open' | 'declined';
  readonly about: MemoryAbout;
  /** The new line; absent = the old one goes and nothing takes its place. */
  readonly text?: string;
  /** Whose words the new line is. */
  readonly words: MemoryWords;
  /** The line that left, or would leave. */
  readonly old?: { readonly id: string; readonly text: string };
  /** It came about by his click on the card. */
  readonly pressed?: true;
  readonly private?: true;
  /** With `kept`. */
  readonly change?: MemoryChange;
  /** With `open`: the workspace it was said in. */
  readonly project?: string;
}

/** One turn: `## User`, or an answer under the assistant's name (`speaker.ts`). Identity is the turn INDEX in the note. */
export interface ChatNoteTurn {
  role: 'user' | 'assistant';
  /** Local ISO timestamp from the heading (`2026-09-13T14:32:00`), or null. */
  at: string | null;
  meta: ChatTurnMeta;
  /** Body text without the attachment block, tool fences, or the meta comment. */
  text: string;
  /**
   * Assistant turns only: the model's own reasoning of this turn
   * (req-371), persisted inside a ````drey-thinking fence — display
   * only, never replayed to the model. Absent when it sent none.
   */
  thinking?: string;
  /** User turns only: the trailing link-only block. */
  attachments: ChatNoteAttachment[];
  /** ```drey-tool lines in persisted order. */
  tool: ChatToolEntry[];
  /** ```drey-context citations (ADR-0072): what this turn was given; assistant turns only. */
  context: ChatContextEntry[];
  /** Why a chip-on turn retrieved nothing (`null` when off or hits came back). */
  contextStatus: ChatContextStatus | null;
  /** Char offset of this turn's heading — `truncateFrom` slices here. */
  start: number;
}

/**
 * One persisted citation line inside a ```drey-context fence.
 */
export interface ChatContextEntry {
  /** The vault's display name; absent on notes written before it existed. */
  vault?: string;
  path: string;
  heading: string;
  line: number;
}

/**
 * What happened when this turn asked the vault (ADR-0072): persisted as a
 * `{"status":…}` line inside the ```drey-context fence whenever the Vault
 * chip was on but produced NO hits — so the panel can say WHY nothing
 * came back (nothing found / no section index / the lookup failed / the
 * custom selection references no registered vault) instead of staying
 * silent. Plain hits carry no status, just cites.
 *
 * `disabled` and the `floor` of `empty` are only read, never written:
 * notes from before milestone 80 carry them (the embedding retrieval was
 * switched off / nothing scored above its floor).
 */
export type ChatContextStatus =
  | { kind: 'empty'; floor?: number }
  | { kind: 'unavailable' }
  | { kind: 'disabled' }
  | { kind: 'unregistered' }
  | { kind: 'error'; message: string };

/** The frontmatter fields a chat note reads. Everything else is the user's. */
export interface ChatNoteFrontmatter {
  kind: string | null;
  provider: string | null;
  model: string | null;
  session: string | null;
  title: string | null;
  created: string | null;
  updated: string | null;
  /**
   * The document the chat is bound to, as the app's doc key
   * (`vaultId::relativePath`); null/absent = an unbound chat (req: the
   * panel follows the active document — switching to a note opens the
   * newest chat bound to it).
   */
  note: string | null;
  /** D-293: `readPrivate: true`, a turn of the chat read a *Private* folder, whatever became of the turn. */
  readPrivate?: true;
  /** ADR-0152: the sources of text from others the chat read (`readForeign:`), whatever became of the turn; absent = none. */
  readForeign?: readonly string[];
  /** The effort level the owner picked for the chat (`effort:`), as written; absent = the default of each turn. */
  effort?: string;
  /** The id of the profile the chat has (`profile:`); absent = written before there were profiles, or by nobody yet: the default one. */
  profile?: string;
  /** The model the owner picked for the chat (`pickedModel:`, with `pickedProvider:` and `pickedAddress:`); absent = the profile's. */
  pickedModel?: ChosenModel;
  /** ADR-0204: the thing of an ability the chat belongs to (`about:`), as its key; absent: none. */
  about?: string;
}

export interface ChatNoteView {
  frontmatter: ChatNoteFrontmatter;
  turns: ChatNoteTurn[];
  /**
   * req-581: the turn manifests of the note turns, keyed by the reply's `at` stamp — added by the
   * plugin's read (they live on this machine, never in the note); absent when there are none.
   */
  manifests?: Readonly<Record<string, ManifestView>>;
}

/** One chat in the picker: path + display title + last-activity stamp. */
export interface ChatSummary {
  path: string;
  title: string;
  updated: string | null;
  /** The bound document's doc key, or null for an unbound chat. */
  note: string | null;
  /** ADR-0204: the key of the thing it belongs to; absent: none. */
  about?: string;
}
