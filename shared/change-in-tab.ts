/**
 * A plugin's change of a note that is open in a tab: made in the tab's text
 * and saved, then looked at again. A save answers nothing: it also ends when
 * the user cancels its conflict dialog, takes the version on disk instead, or
 * the write fails, so only the tab tells what became of the change.
 */
import { lineDiff } from './text-diff.js';

/** What this needs of the plugin API's `documents`; spelled out, because that type needs the DOM and `shared/` has none. */
export interface TabDocuments {
  get(path: string, at: { vaultId: string | null }): { readonly buffer: string; readonly saved: string } | null;
  setBuffer(path: string, content: string, at: { vaultId: string | null }): boolean;
  save(path: string, at: { vaultId: string | null }): Promise<void>;
}

/** `saved`: the file holds the change. `unsaved`: only the tab holds it. `undone`: neither does. */
export type TabChangeOutcome = 'saved' | 'unsaved' | 'undone';

/**
 * What became of a change the main process asked the window to make in a tab. `refused`: nothing was changed, since
 * no tab holds the note, or it holds another text by now, or it takes none. `unanswered`: the window did not answer
 * in time, so it is not known whether the tab holds the change.
 */
export type OpenTabOutcome = TabChangeOutcome | 'refused' | 'unanswered';

/** A change of a tab's text: `before` is the text it was made from, and a tab that holds another by now refuses it. */
export interface OpenTabChange {
  readonly before: string;
  readonly after: string;
}

export async function changeInTab(
  documents: TabDocuments,
  note: { readonly path: string; readonly vaultId: string | null },
  before: string,
  after: string,
): Promise<TabChangeOutcome> {
  const at = { vaultId: note.vaultId };
  if (!documents.setBuffer(note.path, after, at)) {
    return 'undone';
  }
  await documents.save(note.path, at);
  const tab = documents.get(note.path, at);
  if (tab === null) {
    return 'undone';
  }
  if (holdsChange(tab.saved, before, after)) {
    return 'saved';
  }
  return holdsChange(tab.buffer, before, after) ? 'unsaved' : 'undone';
}

/**
 * Whether `text` holds the change from `before` to `after`: every line the
 * change wrote is there, and no line it replaced is left over. The whole text
 * need not match: a merge or the user's typing may have changed other lines,
 * and the save sets the note's `updated:` date, whatever the change wrote there.
 */
export function holdsChange(text: string, before: string, after: string): boolean {
  if (text === after) {
    return true;
  }
  const found = countLines(text);
  const wanted = countLines(after);
  return lineDiff(before, after).every((row) => {
    const [has, needs] = [found.get(row.text) ?? 0, wanted.get(row.text) ?? 0];
    return row.type === 'context' || row.text.startsWith('updated:') || (row.type === 'add' ? has >= needs : has <= needs);
  });
}

function countLines(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of text.split('\n')) {
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  return counts;
}
