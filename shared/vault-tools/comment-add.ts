/**
 * `vault_comment_add` (req-582, ADR-0113): a new thread on a passage of a note, and with it the wordings a question
 * offers. It changes the comment file only; the passages are looked up in the note as the owner sees it now.
 */
import { lineAt, lineStarts, mrsfTimestamp, newCommentId, spanOf } from '../review';
import { changeComments } from './comment-write';
import { askedRefusal, locateForChange, type CommentCall, type Located } from './comments';
import { currentText } from './current-text';
import { findQuote, oneLine } from './quote';
import { fail, ok, type McpToolResult } from './types';
import { placedWordings, parseWordings } from './wordings';

export async function vaultCommentAdd(call: CommentCall, args: Record<string, unknown>): Promise<McpToolResult> {
  const quote = typeof args['quote'] === 'string' ? args['quote'] : '';
  const text = typeof args['text'] === 'string' ? args['text'].trim() : '';
  if (quote.trim() === '') {
    return fail('Error: `quote` is empty — give the passage the comment is about.');
  }
  if (text === '') {
    return fail('Error: `text` is empty — write the comment.');
  }
  const wordings = parseWordings(args['wordings']);
  if (typeof wordings === 'string') {
    return fail(wordings);
  }
  const found = await locateForChange(call, args);
  if ('content' in found) {
    return found;
  }
  const { vault, path } = found;
  const place = await quotedPlace(call, found, quote);
  if ('content' in place) {
    return place;
  }
  const early = placedWordings(place.note, wordings);
  if (typeof early === 'string') {
    return fail(early);
  }
  const declined = await askedRefusal(call, found, 'vault_comment_add', args);
  if (declined !== null) {
    return declined;
  }
  // The question may stand for minutes: the comment goes where the passage stands now, or nowhere.
  const now = await quotedPlace(call, found, quote);
  if ('content' in now) {
    return now;
  }
  const { note, from, to } = now;
  const offered = placedWordings(note, wordings);
  if (typeof offered === 'string') {
    return fail(offered);
  }
  const answer = await changeComments(call.deps, vault, path, (sidecar) => {
    const id = newCommentId();
    sidecar.add({ id, author: call.author, timestamp: mrsfTimestamp(), text, resolved: false, ...spanOf(note, from, to), selected_text: note.slice(from, to), ...(offered.length > 0 ? { x_drey_wordings: offered } : {}) });
    return `Opened thread ${id} on ${path}, line ${lineAt(lineStarts(note), from)}, as ${call.author}. The note is unchanged.`;
  });
  return typeof answer === 'string' ? ok(answer) : answer;
}

/** The quoted passage in the note as it is now, or the refusal. */
async function quotedPlace(call: CommentCall, found: Located, quote: string): Promise<{ note: string; from: number; to: number } | McpToolResult> {
  const note = await currentText(call.deps, found.vault.id, found.path);
  if (note === null) {
    return fail(`Error: ${found.path} does not exist.`);
  }
  const at = findQuote(note.text, quote);
  return typeof at === 'string' ? fail(`Error: the quote "${oneLine(quote, 80)}" ${at}.`) : { note: note.text, ...at };
}
