/**
 * The always layer's companion parts (req-542): the precedence line, the focus block,
 * the journal's index line and the text `journal_read(day)` answers with. Prompt text, English like every
 * prompt; the host puts them into the turn, the context assembler orders them (identity, the owner, focus,
 * memory, then the journal and the topic list). Changing a word here is a prompt change: the replay suite
 * gates it.
 */

/** How many days back the index line looks (today included): "this week". */
export const JOURNAL_INDEX_DAYS = 7;

/** The read tool that pulls one day's entries. */
export const JOURNAL_READ_TOOL = 'journal_read';

export const JOURNAL_READ_DESCRIPTION =
  "Read your journal entries of one day: the facts under the Pia heading of that day's daily note, as the note holds them now. Use it when a question needs what happened on a day the journal line lists.";

/** §6.1 *Precedence*: one line in the prompt. */
export const PRECEDENCE_LINE = "When they disagree, the owner's prompt wins over your focus, your focus over your memory, and your memory over your journal.";

/** `focus.md` as its block; '' when the file is absent or empty. */
export function focusBlock(focus: string | null): string {
  const text = (focus ?? '').replace(/\r\n/g, '\n').trim();
  return text === '' ? '' : `## Focus\n\nWhat occupies the owner now:\n\n${text}`;
}

/** The index line: the days of the last week whose daily note holds entries of hers, oldest first. */
export function journalIndexLine(days: readonly string[]): string {
  const sorted = [...new Set(days)].sort();
  if (sorted.length === 0) {
    return `Journal: no entries in the last ${JOURNAL_INDEX_DAYS} days.`;
  }
  return `Journal: entries on ${sorted.join(', ')}. Read a day with ${JOURNAL_READ_TOOL}.`;
}

/** What `journal_read(day)` answers: the day's entries, or one sentence when there are none. */
export function journalReadText(day: string, entries: readonly string[] | null): string {
  if (entries === null) {
    return `There is no daily note for ${day}.`;
  }
  return entries.length === 0 ? `No journal entries on ${day}.` : [`Journal of ${day}:`, ...entries].join('\n');
}

/**
 * What `journal_read(day)` answers when the day's daily note lies in a folder closed to this model (milestone
 * 896): the workspace's access lists hold for her journal too.
 */
export function journalClosedText(day: string): string {
  return `Error: the daily note of ${day} lies in a folder that is closed to you (Deny, or Private and you are not trusted with private folders); its journal entries are not read. Do not ask for them again.`;
}

/** A `YYYY-MM-DD` that names a real day; anything else is refused by the tool. */
export function isJournalDay(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
}
