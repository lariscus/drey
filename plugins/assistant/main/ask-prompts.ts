/**
 * The Ask prompts and the current-turn user message builder, extracted
 * from the former Actions engine when the ask flow moved to the chat engine
 * (ADR-0048). Pure string shaping: the role texts, the user message and
 * the naming call. `system-prompt.ts` assembles the system prompt around
 * the role text (environment, tools, rules — ADR-0071).
 */
import type { AskFile, AskRequest } from '../shared/ask';
import { documentLine } from '../shared/replay-user-turn.js';
import { backMessage } from '../shared/own-answer.js';
import { timeLine, zoneHere } from '../shared/time-line.js';
import { namedOnly } from '../../../shared/conversation';
import { drawingFormat } from '../../../shared/drawing/drawing-file';
import { CARRIED, type Naming } from './naming';

export const ASK_SYSTEM = `This conversation is about a Markdown document. The owner either asks a question about it or gives an instruction to change it. Further files may be attached below the document; treat them as read-only reference for this reply.

Your reply has one of two forms:
- Question: answer in plain prose; the document stays as it is.
- Change: at most one short lead-in sentence, then the FULL document with the change in it, in a fenced block whose info string is "document", opened with FOUR backticks so ordinary fences inside the document survive:

\`\`\`\`document
...the complete document...
\`\`\`\`

Use the Change form only when the owner explicitly asks you to modify, add to or rewrite the document. Everything else is a Question, also a short confirmation or follow-up to your own previous reply ("yes, do that", "go ahead"): continue what you offered there and answer in prose. An answer, a list or a lookup result goes into the document only when he asked for it to be written there.
Earlier turns of this conversation are shown as plain text; these two reply forms still apply.`;

/** What the owner's message may hold, where the call changes the document alone, and where it changes other files too. */
const ASKS_OF_DOCUMENT =
  'The owner asks questions about it, orders changes to it, or does both in one message. Further files may be attached below the document; treat them as read-only reference for this reply.';
const ASKS_OF_FILES =
  'The owner asks questions, gives orders, or does both in one message; an order can also be about another file. Further files may be attached below the document: they are for reference, and you change one only when he orders it.';

const WRITTEN =
  'Your change is written into the document at once. Drey shows the owner which places differ and lets him take back each of them, so the document holds its text alone, without marks of what changed. When the changes are made, say so in one sentence and answer what he asked besides; give reasons when he asks for them.';

const WAITS =
  'Each call waits as one change beside the document, with your why (which part it is about, what is wrong, why it matters, what your wording changes), that the owner accepts or rejects as a whole. Everything that changes for the same reason goes into one call; another reason is another call. Make every change the owner asked for; a later edit builds on your earlier ones. When the changes are made, say in one or two sentences what you changed.';

/**
 * The ask role where the provider runs a tool loop (ADR-0071): the
 * document is changed with `vault_edit` — a replacement of the
 * part that changes — instead of being returned whole. `ASK_SYSTEM`
 * above stays the protocol for a call without tools.
 */
// ADR-0174: what the owner asks for in the conversation is written; the answer to his reply in a comment thread proposes (`waits`).
// `others`: the call may change other files too.
export function askToolsSystem(path: string, named = false, waits = false, others = false): string {
  const where = named
    ? 'The message names it without its text: read what you need of it with vault_read first. What you read earlier in this conversation may be older than the document.'
    : 'Its current text is in the message.';
  // ADR-0184: the tools say how; this only keeps the rules for Markdown below from being tried on a drawing.
  const kind = drawingFormat(path) === null ? 'a Markdown document' : 'a draw.io drawing, read with vault_drawing and changed with vault_drawing_change';
  return `This conversation is about ${kind}: \`${path}\`. ${where} ${others ? ASKS_OF_FILES : ASKS_OF_DOCUMENT}

- Question: answer in plain prose; the document stays as it is.
- Change: call vault_edit with the document's path and replace exactly the text that has to change, all of it in as few calls as you can. A long passage or a table cell you name (its first and last words, or its row and column) instead of copying it; a short piece you copy into old_text character for character from the text you read. When a call does not fit, the error says why and shows what stands there: correct it and retry. To restructure the whole document, use vault_write with mode "overwrite". ${waits ? WAITS : WRITTEN}

Change the document only when the owner asks you to modify, add to or rewrite it, or when he agrees to a change of the document you offered ("yes, do that", "go ahead"). A confirmation of anything else (look something up, explain more) is a Question: continue what you offered there and answer in prose. An answer, a list or a lookup result goes into the document only when he asked for it to be written there.
Earlier turns of this conversation are shown as plain text; these rules still apply.`;
}

/**
 * Answer-only variant, used when the note chip is deselected (`note:
 * null`): there is no document to edit, so the document-fence form is
 * dropped entirely — the model has nothing to return a whole document
 * against.
 */
export const ASK_ANSWER_SYSTEM = `This conversation is about the owner's notes, and no document is attached to change. Files in the message are read-only context for this reply.

Answer in plain prose.

Earlier turns of this conversation are shown as plain text; this reply form still applies.`;

/** {@link ASK_SYSTEM} for a document the vault tools cannot reach (a file outside the vaults), in a call that may change notes. */
export const ASK_WRITES_SYSTEM = ASK_SYSTEM.replace(
  'treat them as read-only reference for this reply.',
  'they are for reference, and you change one only when the owner orders it. An order about another file is carried out with the tools, before you reply in one of the two forms.',
);

/** {@link ASK_ANSWER_SYSTEM} where the call may change notes: a file in the message is then no reason to leave an order undone. */
export const ASK_ANSWER_WRITES_SYSTEM = ASK_ANSWER_SYSTEM.replace(
  'Files in the message are read-only context for this reply.',
  'Files in the message are for reference, and you change one only when the owner orders it.',
);

/**
 * req-698 (D11): the role of a review pass from *Review* — a fresh call in a new chat, so there is no earlier
 * turn. The user message carries the document and the `REVIEW HAND-OVER` (`plugins/assistant/shared/
 * review-handover.ts`), which holds the point of view and every rule of a review. This text says who answers and
 * stands first: no companion rides a review. Names no tool: the tool line of the call does (ADR-0071).
 */
export const REVIEW_SYSTEM = `You are the reviewer of one Markdown document, on your own: the document is new to you, and nobody answers questions during the review. The message holds the document's current text and a hand-over: whose eyes you review with, what to look for and how you leave your findings. Your findings go beside the text by the hand-over's rules, and your answer is plain prose about them. Write everything in the document's language, the why of a change, a comment and your answer; the line under INSTRUCTION / QUESTION is the program's and tells no language.`;

/**
 * req-654a, req-663: the open comment threads that wait on Pia ride every turn on a note that has
 * them — a count and a rule, appended to the user message (it changes from turn to turn, so never
 * the system prompt, req-349). A thread she wrote last waits on the owner and is not counted. It
 * names `vault_comments`, so it rides only a call that offers that tool (ADR-0071).
 */
export function openCommentsBlock(path: string, count: number): string {
  const threads = count === 1 ? '1 open comment thread is' : `${count} open comment threads are`;
  return (
    `OPEN COMMENTS:\n\`${path}\`: ${threads} waiting on you, after the question above. Read them with vault_comments. ` +
    "Change the text where the thread's author asked for it, answer in that thread, " +
    'and resolve it once what it asked for is done.'
  );
}

/** The per-turn extras of an ask message (req-674). */
export interface AskMessageParts {
  /** When the message was sent, as its turn in the chat note says it. */
  readonly at?: string | null;
  /** What changed in the document since Pia's last turn (`sectionChangesBlock`); null when nothing did. */
  readonly changes?: string | null;
  /** False: the document is named, not repeated — the message as the history keeps it. Default true. */
  readonly documentInline?: boolean;
  /** Which files the call's model reads itself: they stand as a line. Absent: every file rides with its text. */
  readonly naming?: Naming;
  /**
   * req-810: which of the questions Pia asked on cards last time the owner answered (`questionsBlock`); null when
   * her last turn asked none. Rides this call's message only.
   */
  readonly questions?: string | null;
  /** ADR-0181: the texts of the skills he put on the message (`skillsBlock`); the history keeps them. */
  readonly skills?: string;
  /** ADR-0227: what came back from the agents, as the turn's record keeps it (`reportsText`). */
  readonly reports?: string;
}

/**
 * The user message of an ask turn. `changes` (req-674) stands right before the document it
 * describes; the history keeps it, and keeps the document as one line (`documentInline: false`, or its name).
 */
/** The question went out once more with the web on, and the answer before did more than read. */
const ASKED_AGAIN =
  'SENT AGAIN: the owner turned the web on and sent the question above a second time. What your last answer already did (a change in a note, a comment, a build) stands: do what was missing.';

/** *Continue* below an answer that ran out of tool rounds. */
const GO_ON =
  'GO ON: the tool rounds of your last answer were used up before the work was done, and the owner pressed Continue. Go on from there with a new budget: do what is still open and finish the answer. What you already changed stands. Older tool results are shortened in the history; read again what you need. Answer in the language of the conversation.';

export function buildAskUserMessage(request: AskRequest, extras: AskMessageParts = {}): string {
  const naming = extras.naming ?? CARRIED;
  const time = timeLine(extras.at ?? null, zoneHere());
  if (request.back !== undefined) {
    return [...(time === null ? [] : [time]), backMessage(request.back, extras.reports ?? '')].join('\n\n');
  }
  const parts = [...(time === null ? [] : [time]), `INSTRUCTION / QUESTION:\n${request.question.trim()}`];
  // req-810: the questions of her last turn's cards — answered or not — right after the message that holds the answers.
  if (extras.questions !== undefined && extras.questions !== null && extras.questions !== '') {
    parts.push(extras.questions);
  }
  if (request.again === true) {
    parts.push(ASKED_AGAIN);
  }
  if (extras.skills !== undefined && extras.skills !== '') {
    parts.push(extras.skills);
  }
  if (request.goOn === true) {
    parts.push(GO_ON);
  }
  // req-699: the owner's reply in a comment thread — the thread and what he rejected, placed right after the question.
  // An answer in that thread, not a review (prompt review F-2): the review rule does not ride this call.
  if (request.reply !== undefined && request.reply.trim() !== '') {
    parts.push(`COMMENT REPLY:\n${request.reply}`);
  }
  // req-698 (D11): a review pass's hand-over — what to check and how the findings land, after the question.
  if (request.review !== undefined && request.review.trim() !== '') {
    parts.push(`REVIEW HAND-OVER:\n${request.review}`);
  }
  // The composer's selection chip rode this question (req-490): the same block name the
  // Action engine uses, placed before the document it is a part of.
  if (request.selection !== undefined && request.selection.trim() !== '') {
    parts.push(
      `SELECTED SECTION (the question is about this part of the document):\n${request.selection}`,
    );
  }
  if (request.note !== null) {
    if (extras.changes !== undefined && extras.changes !== null && extras.changes !== '') {
      parts.push(extras.changes);
    }
    parts.push(documentPart(request.note, naming.document, extras.documentInline !== false));
  }
  for (const [index, file] of request.extraFiles.entries()) {
    const name = naming.files[index] ?? null;
    parts.push(name === null ? `FILE (${file.path}):\n${file.body}` : `FILE (${name}): ${namedOnly(file.path, file.body, file.edited)}`);
  }
  return parts.join('\n\n');
}

function documentPart(note: AskFile, named: boolean, inline: boolean): string {
  if (named) {
    return `DOCUMENT (${note.path}): ${namedOnly(note.path, note.body, note.edited)}`;
  }
  return inline ? `DOCUMENT (${note.path}):\n${note.body}` : documentLine(note.path);
}
