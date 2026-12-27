/**
 * What a conversation's record says of the texts from others it read, off its frontmatter alone. Beside
 * `web-tab-tools.ts` and not in the vault tools, for a note's surface asks it too.
 */
import { frontmatterBlock } from './frontmatter-end';
import { OWN_TABS_SOURCE } from './web-tab-tools';

/** The frontmatter key of a chat note whose conversation read text from others. */
export const FOREIGN_RECORD_KEY = 'readForeign';

/** Whether the text of a conversation's record says that the conversation read text from others: its answers may repeat it. */
export const recordsForeign = (text: string): boolean => recordLine(text) !== undefined;

const recordLine = (text: string): string | undefined =>
  (frontmatterBlock(text)?.yaml ?? '').split(/\r?\n/).find((line) => line.startsWith(`${FOREIGN_RECORD_KEY}:`));

/** Whether the conversation of this record read one of the owner's own tabs. A line Drey did not write so counts as one that says it. */
export function recordsOwnTabs(text: string): boolean {
  const line = recordLine(text);
  if (line === undefined) {
    return false;
  }
  try {
    const names: unknown = JSON.parse(line.slice(FOREIGN_RECORD_KEY.length + 1));
    return !Array.isArray(names) || names.length === 0 || names.includes(OWN_TABS_SOURCE);
  } catch {
    return true;
  }
}
