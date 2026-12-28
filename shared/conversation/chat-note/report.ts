/**
 * A report in a chat note: the ```drey-tool line `{"report":…}` of an answer. While the owner has not said where it goes,
 * the line holds its text, so the text stands in the note exactly once and outlives a restart; once it is a note of its
 * own, the line names that note and the text is gone; once he keeps it in the chat, the text stands in the answer.
 * Pure string in, pure string out; the one turn is changed as text, so whatever the owner wrote into the note stays.
 */
import { normalizeEol } from './frontmatter.js';
import { parseToolLine } from './lines.js';
import { parseChatNote } from './parse.js';
import { withoutOwnMarks } from './own-marks.js';
import { turnHeading } from './speaker.js';
import { TOOL_FENCE_TAG, type ChatNoteTurn, type ChatReportEntry, type ChatToolEntry } from './types.js';
import { toolEntryLine } from './write.js';

/** Where the report is: the line that waits, by its id, or an answer that is saved as a note, by its place and its words. */
export type ReportAt = { readonly id: string } | { readonly turn: number; readonly text: string };

/** What became of a report. `written`: the step of the note it was added to, for *Undo*. */
export type ReportOutcome =
  | { readonly state: 'filed'; readonly vault: string; readonly path: string; readonly written?: Extract<ChatToolEntry, { kind: 'written' }> }
  | { readonly state: 'kept' };

/** A report found in a note: the turn, and the line that waits (absent for an answer that is saved as a note). */
export interface FoundReport {
  readonly turn: number;
  readonly entry?: ChatReportEntry;
  /** The words the note gets. */
  readonly text: string;
}

const isOpen = (entry: ChatToolEntry, id: string): entry is ChatReportEntry => entry.kind === 'report' && entry.id === id && entry.state === 'open';

/** The report of `at` as the note holds it now; null when it is settled or gone, or the answer reads otherwise by now. */
export function findReport(turns: readonly ChatNoteTurn[], at: ReportAt): FoundReport | null {
  if (!('id' in at)) {
    const turn = turns[at.turn];
    return turn?.role === 'assistant' && turn.text !== '' && turn.text === normalizeEol(at.text) ? { turn: at.turn, text: turn.text } : null;
  }
  for (const [turn, { tool }] of turns.entries()) {
    const entry = tool.find((one): one is ChatReportEntry => isOpen(one, at.id));
    if (entry !== undefined) {
      return { turn, entry, text: entry.text ?? '' };
    }
  }
  return null;
}

/** The line the outcome leaves in the note. */
function settledEntry(found: FoundReport, outcome: ReportOutcome): ChatReportEntry {
  const id = found.entry?.id ?? `saved-${found.turn}`;
  return outcome.state === 'filed'
    ? { kind: 'report', id, vault: outcome.vault, path: outcome.path, state: 'filed' }
    : { kind: 'report', id, vault: found.entry?.vault ?? '', path: found.entry?.path ?? '', state: 'kept' };
}

/** The note with the outcome in it; null when the report is no longer there to settle. */
export function settleReport(noteText: string, at: ReportAt, outcome: ReportOutcome): string | null {
  const normalized = normalizeEol(noteText);
  const { turns } = parseChatNote(normalized);
  const found = findReport(turns, at);
  if (found === null) {
    return null;
  }
  const end = turns[found.turn + 1]?.start ?? normalized.length;
  const start = turns[found.turn]!.start;
  const written = outcome.state === 'filed' && outcome.written !== undefined ? [outcome.written] : [];
  const lines = [settledEntry(found, outcome), ...written].map(toolEntryLine);
  const segment = normalized.slice(start, end).split('\n');
  const changed = found.entry === undefined ? withFence(segment, lines) : withoutText(segment, found.entry.id, lines, outcome.state === 'kept' ? found.text : null);
  return changed === null ? null : normalized.slice(0, start) + changed.join('\n') + normalized.slice(end);
}

/** A heading of the report that reads as a turn's own (`## User`) goes one level down, or it would cut the answer in two; nothing in it reads as a record of Drey's. */
function asAnswer(text: string): string {
  const lines = text.split('\n');
  return withoutOwnMarks(lines.map((line, i) => (turnHeading(line, lines[i + 1]) === null ? line : `#${line}`)).join('\n'));
}

/** The turn with the waiting line replaced, and `kept` before the fence it stands in. */
function withoutText(segment: readonly string[], id: string, lines: readonly string[], kept: string | null): string[] | null {
  const at = segment.findIndex((line) => {
    const entry = parseToolLine(line);
    return entry !== null && isOpen(entry, id);
  });
  const fence = segment.lastIndexOf(`\`\`\`${TOOL_FENCE_TAG}`, at);
  if (at < 0 || fence < 0) {
    return null;
  }
  return [...segment.slice(0, fence), ...(kept === null ? [] : [asAnswer(kept), '']), ...segment.slice(fence, at), ...lines, ...segment.slice(at + 1)];
}

/** The turn with a fence of its own at the end: an answer may have none. */
function withFence(segment: readonly string[], lines: readonly string[]): string[] {
  let end = segment.length;
  while (end > 0 && segment[end - 1]!.trim() === '') {
    end -= 1;
  }
  return [...segment.slice(0, end), '', `\`\`\`${TOOL_FENCE_TAG}`, ...lines, '```', ...(end < segment.length ? segment.slice(end) : [''])];
}
