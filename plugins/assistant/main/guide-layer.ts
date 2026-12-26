/**
 * The layer of the system prompt that names the guides (ADR-0175). It rides only a call that offers `guide_read`: the
 * engine hands the list in then, and none otherwise. The rule about tags needs their guide; without it there is no
 * convention to follow. Prompt text.
 */
import { GUIDE_READ_TOOL, guideLines } from '../../../shared/guides';
import type { ToolSpec } from '../../../shared/llm';
import type { GuideEntry } from '../../../shared/plugin-api';

const TAGS_GUIDE = 'tags';

const READ_FIRST =
  'Read the matching guide before you write or change a #tag or a task, and before you answer a question about Drey or about what you can do in it: do not answer from memory, the owner can change how things are set up.';

const TAGGING = 'Tag only when the owner asks for it, or in a new note you write where his other notes plainly bear tags. Never add tags to text that is there without being asked.';

/** The guides a call can read: the list while the host offers the tool for it, else none. */
export function guidesOffered(offered: readonly ToolSpec[] | undefined, list: (() => readonly GuideEntry[]) | undefined): readonly GuideEntry[] {
  return offered?.some((tool) => tool.name === GUIDE_READ_TOOL) === true ? (list?.() ?? []) : [];
}

export function guideLayer(guides: readonly GuideEntry[]): string {
  if (guides.length === 0) {
    return '';
  }
  return [
    `Guides hold instructions about Drey and its plugins. ${GUIDE_READ_TOOL} reads one by its id:`,
    guideLines(guides),
    READ_FIRST,
    ...(guides.some(({ id }) => id === TAGS_GUIDE) ? [TAGGING] : []),
  ].join('\n');
}
