/**
 * The layer of the system prompt that names the guides (ADR-0175). It rides only a call that offers `guide_read`: the
 * engine hands the list in then, and none otherwise. The rule about tags needs their guide; without it there is no
 * convention to follow. Prompt text.
 */
import { GUIDE_READ_TOOL, guideLines } from '../../../shared/guides';
import type { ToolSpec } from '../../../shared/llm';
import type { GuideEntry } from '../../../shared/plugin-api';

const TAGS_GUIDE = 'tags';

/** When to read one, in words that name only what a guide is there for. */
function readFirst(has: (id: string) => boolean): string {
  const written = [...(has(TAGS_GUIDE) ? ['a #tag'] : []), ...(has('tasks') ? ['a task'] : [])];
  const before = [
    ...(written.length === 0 ? [] : [`before you write or change ${written.join(' or ')}`]),
    ...(has('drey') || has('manual') ? ['before you answer a question about Drey or about what you can do in it'] : []),
  ];
  const when = before.length === 0 ? 'before you do what its line names' : before.join(', and ');
  return `Read the matching guide ${when}: do not answer from memory, the owner can change how things are set up.`;
}

const TAGGING = 'Tag only when the owner asks for it, or in a new note you write where his other notes plainly bear tags. Never add tags to text that is there without being asked.';

/** The guides a call can read: the list while the host offers the tool for it, else none. */
export function guidesOffered(offered: readonly ToolSpec[] | undefined, list: (() => readonly GuideEntry[]) | undefined): readonly GuideEntry[] {
  return offered?.some((tool) => tool.name === GUIDE_READ_TOOL) === true ? (list?.() ?? []) : [];
}

export function guideLayer(guides: readonly GuideEntry[]): string {
  if (guides.length === 0) {
    return '';
  }
  const has = (wanted: string): boolean => guides.some(({ id }) => id === wanted);
  return [
    `Guides hold instructions about Drey and its plugins. ${GUIDE_READ_TOOL} reads one by its id:`,
    guideLines(guides),
    readFirst(has),
    ...(has(TAGS_GUIDE) ? [TAGGING] : []),
  ].join('\n');
}
