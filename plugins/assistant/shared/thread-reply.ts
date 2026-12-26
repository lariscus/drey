/**
 * The answer to the owner's comments (req-849; reverses req-699's *a reply is answered at once*): he leaves
 * comments and replies, then sends them, and the model answers in each thread he sent. The note is attached
 * to the ask as usual; the threads and the changes the owner rejected since the last send ride the user
 * message as its `COMMENT REPLY` block, so the model sees them even when no comment tool rides the call.
 * Prompt text. It names no tool: a prompt names a tool only when it is attached (ADR-0071).
 */

/** The thread as the base hands it over (`CommentThreadInfo`, SDK 1.78). */
export interface ReplyThread {
  readonly id: string;
  readonly quote: string;
  readonly line: number | null;
  readonly detached: boolean;
  readonly messages: readonly { readonly author: string; readonly text: string }[];
  /** The thread is one of your own open changes (req-404): what it proposes — for its first place, and `places` (SDK 1.142, req-830) for every place of a change in several places. */
  readonly suggestion?: {
    readonly proposed: string;
    readonly insertAfter: boolean;
    readonly places?: readonly { readonly quote: string; readonly proposed: string; readonly insertAfter: boolean }[];
  };
}

function flat(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function placeOf(thread: ReplyThread): string {
  if (thread.detached) {
    return 'detached: the passage is no longer in the note';
  }
  return thread.line === null ? 'whole note' : `line ${thread.line}`;
}

/** What one place of an open change proposes. */
function proposedWords(proposed: string, insertAfter: boolean): string {
  const text = flat(proposed);
  return insertAfter ? `to insert after it: "${text}"` : text === '' ? 'to delete it' : `to replace it with: "${text}"`;
}

/** What an open change of yours proposes, and that a new change at that place replaces it whole (D-286). */
function changeLine(suggestion: NonNullable<ReplyThread['suggestion']>): string {
  const places = suggestion.places ?? [];
  if (places.length <= 1) {
    return `Your open change ${proposedWords(suggestion.proposed, suggestion.insertAfter)}. A new change at this place replaces it.`;
  }
  const each = places.map((place) => `"${flat(place.quote)}" ${proposedWords(place.proposed, place.insertAfter)}`).join('; ');
  return `Your open change has ${places.length} places: ${each}. A new call that changes any of them replaces the whole change, so make that call with every place the change should keep.`;
}

/** The thread with its id, place, passage and messages; the owner's reply is its last message. */
export function threadBlock(path: string, thread: ReplyThread): string {
  const head = `[thread ${thread.id}] ${placeOf(thread)}${thread.quote === '' ? '' : `: "${flat(thread.quote)}"`}`;
  const lines = thread.messages
    .filter((m) => m.text !== '')
    .map((m) => `  ${m.author || 'unknown'}: ${m.text.replace(/\n/g, '\n    ')}`);
  if (thread.suggestion !== undefined) {
    lines.unshift(`  ${changeLine(thread.suggestion)}`);
  }
  return `The thread on ${path}:\n\n${[head, ...lines].join('\n')}`;
}

/** One change of yours the owner rejected (req-654, `RejectedChangeInfo`, SDK 1.106). */
export interface RejectedChange {
  readonly quote: string;
  readonly proposed: string;
  readonly insertAfter: boolean;
}

export const SEND_LEAD =
  'The owner left comments on this note and sends them to you now. Each thread below ends with messages of ' +
  'his you have not answered yet: answer him in each of those threads, one answer in each, in that thread. ' +
  'Check what he says against the note first: read the passage, and say plainly where he is right and where ' +
  'he is not, in a few sentences. Where he asks for a change to the text, make it: your edits arrive as ' +
  'changes with your why that he accepts or rejects as a whole. One call is one change: first collect every ' +
  'passage that changes for the same reason, then put them all into that one call, never a second one for the ' +
  'same reason. Your answer in the thread says what you changed. His message ' +
  'in the thread of one of your open changes is his answer to that change: change it where he asks (one call ' +
  'with the places it now has and the why of the change as it stands), or say why you keep it. Stay with these ' +
  'threads: open no other, and leave the rest of the note as it is. Do not propose a rejected change again ' +
  'unless he asks for it; you may argue for it in your answer. Write in the language of his comments, in the ' +
  'threads, in the why of a change and in your closing words in the conversation.';

/** What a rejected change had proposed. */
function rejectedLine(change: RejectedChange): string {
  const proposed = flat(change.proposed);
  const passage = flat(change.quote);
  if (change.insertAfter) {
    return `- to insert after "${passage}": "${proposed}"`;
  }
  return proposed === '' ? `- to delete "${passage}"` : `- to replace "${passage}" with "${proposed}"`;
}

/**
 * The `COMMENT REPLY` block of a send (req-849): the lead, every thread he sent, and the changes he rejected
 * since the last send.
 */
export function sendBlock(path: string, threads: readonly ReplyThread[], rejected: readonly RejectedChange[]): string {
  const parts = [SEND_LEAD, ...threads.map((thread) => threadBlock(path, thread))];
  if (rejected.length > 0) {
    parts.push(`Changes he rejected since your last answer; do not propose them again:\n${rejected.map(rejectedLine).join('\n')}`);
  }
  return parts.join('\n\n');
}
