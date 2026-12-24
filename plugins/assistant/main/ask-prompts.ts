/**
 * The Ask prompts and the current-turn user message builder, extracted
 * from the former Actions engine when the ask flow moved to the chat engine
 * (ADR-0048). Pure string shaping: the role texts, the user message and
 * the naming call. `system-prompt.ts` assembles the system prompt around
 * the role text (environment, tools, rules — ADR-0071).
 */
import type { AskFile, AskRequest } from '../shared/ask';
import { MAX_EXTRA_FILES } from '../shared/ask.js';
import { documentLine } from '../shared/replay-user-turn.js';
import { namedOnly } from '../../../shared/conversation';
import { CARRIED, type Naming } from './naming';

export const ASK_SYSTEM = `This conversation is about a Markdown document. The user either asks a question about it or gives an instruction to change it. Further files may be attached below the document; treat them as read-only reference for this reply.

Two reply forms, nothing else:
- Question (answer only, change nothing): answer in plain prose. No JSON, no code fences around the answer.
- Change: at most one short lead-in sentence, then the FULL changed document in a fenced block whose info string is "document", opened with FOUR backticks so ordinary fences inside the document survive:

\`\`\`\`document
...the complete document...
\`\`\`\`

For a change you ALWAYS return the whole document, not just the changed part.
Use the Change form ONLY when the user explicitly asks you to modify, add to or rewrite the document. Everything else is a Question, including a short confirmation or follow-up to your own previous reply ("yes, do that", "go ahead"): continue what you offered there (look it up with your tools if you have any) and answer in prose. Never put an answer, a list or a lookup result into the document unless the user asked for it to be written there.
Earlier turns of this conversation are shown as plain text; these two reply forms still apply.`;

/**
 * The ask role where the provider runs a tool loop (ADR-0071): the
 * document is changed with `vault_edit` — an exact replacement of the
 * part that changes — instead of being returned whole. `ASK_SYSTEM`
 * above stays the protocol for a call without tools.
 */
// req-675: the write rule left the signature — a change to the document always waits as a change; req-830: one call is one change, with its why.
export function askToolsSystem(path: string, named = false): string {
  const where = named
    ? 'The user message names it without its text: read what you need of it with vault_read before you say anything about it or change it. What you read earlier in this conversation may be older than the document.'
    : 'Its current text is in the user message.';
  return `This conversation is about a Markdown document: \`${path}\`. ${where} The user either asks a question about it or gives an instruction to change it. Further files may be attached below the document; treat them as read-only reference for this reply.

- Question (answer only, change nothing): answer in plain prose. No JSON, no code fences around the answer.
- Change: call vault_edit with the document's path and replace exactly the text that has to change; copy old_text from the document character for character, never from memory; when the call does not match, the error quotes the file's closest line: re-copy from it and retry. One vault_edit call is one change for the user: everything that changes for the same reason goes into that call's edits, with its why (which part it is about, what is wrong, why it matters, what your wording changes); another reason is another call. Use vault_write with mode "overwrite" only to restructure the whole document. Your changes are not written into the document: each call waits as one change, with your why, that the user accepts or rejects as a whole. Make every change the user asked for; a later edit builds on your earlier ones. When the changes are made, say in one or two sentences what you changed; never repeat the document in your reply.

Change the document ONLY when the user explicitly asks you to modify, add to or rewrite it. Everything else is a Question, including a short confirmation or follow-up to your own previous reply ("yes, do that", "go ahead"): continue what you offered there and answer in prose. Never put an answer, a list or a lookup result into the document unless the user asked for it to be written there.
Earlier turns of this conversation are shown as plain text; these rules still apply.`;
}

/**
 * Answer-only variant, used when the note chip is deselected (`note:
 * null`): there is no document to edit, so the document-fence form is
 * dropped entirely — the model has nothing to return a whole document
 * against.
 */
export const ASK_ANSWER_SYSTEM = `The user asks about their note vault. The attached files are read-only context for this reply -- there is no document to edit.

Answer in plain prose. No JSON, no code fences around the answer.

Earlier turns of this conversation are shown as plain text; this reply form still applies.`;

/**
 * req-698 (D11): the role of a review pass from *Review* — a fresh call in a new chat, so there is no earlier
 * turn. The user message carries the document and the `REVIEW HAND-OVER` (`plugins/assistant/shared/
 * review-handover.ts`), which says from which point of view and how the findings land. Names no tool: the
 * tool line of the call does (ADR-0071).
 */
export const REVIEW_SYSTEM = `You review a Markdown document. Its current text is in the user message, with a hand-over that says from which point of view to review it and how to leave your findings. You leave each finding as a suggestion (the wording you would write, which waits for the owner to accept or reject), never as an opinion or a question. You never change the text directly, and you never return the document or a rewritten part of it in your answer. You write for the owner coming back to the document cold: plain words in the document's language, every term of the document explained the first time, no shorthand.

Your answer is an overview he can triage from the chat alone: a paragraph per finding, as long as it needs: the part of the document, the problem, what you propose. Plain prose; no JSON, no code fences around the answer.`;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * The current date for every ask (57d): without it "recently", "overdue"
 * or "this week" cannot be judged — or turned into a date argument.
 */
export function buildDateNote(now: Date): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `Today is ${now.getFullYear()}-${month}-${day} (${WEEKDAYS[now.getDay()]}).`;
}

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
    "Change the text only where the thread's author asked for it, answer in that thread, " +
    'and resolve it only when what it asked for is done.'
  );
}

/** The per-turn extras of an ask message (req-674). */
export interface AskMessageParts {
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
}

/**
 * The user message of an ask turn. `changes` (req-674) stands right before the document it
 * describes; the history keeps it, and keeps the document as one line (`documentInline: false`, or its name).
 */
export function buildAskUserMessage(request: AskRequest, extras: AskMessageParts = {}): string {
  const naming = extras.naming ?? CARRIED;
  const parts = [`INSTRUCTION / QUESTION:\n${request.question.trim()}`];
  // req-810: the questions of her last turn's cards — answered or not — right after the message that holds the answers.
  if (extras.questions !== undefined && extras.questions !== null && extras.questions !== '') {
    parts.push(extras.questions);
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
  // The renderer already caps the count (`MAX_EXTRA_FILES`); the slice is
  // defence in depth against an over-long payload.
  for (const [index, file] of request.extraFiles.slice(0, MAX_EXTRA_FILES).entries()) {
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
