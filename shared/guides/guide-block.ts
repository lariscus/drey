import type { GuideEntry } from '../plugin-api';
import { guideLines } from './guide-list';
import { GUIDE_READ_TOOL } from './guide-tool';

/** The guide of the plugin Tags; a prompt with a rule of its own about tags asks whether it is there. */
export const TAGS_GUIDE = 'tags';

/** When to read one, in words that name only what a guide is there for. */
function readFirst(has: (id: string) => boolean): string {
  const task = has('tasks') ? ['a task'] : [];
  const before = [
    // A text he asks for says nothing of tags, so the guide is tied to the writing itself.
    ...(has(TAGS_GUIDE) ? [`before you write or rework a text in a note, or change ${['a #tag', ...task].join(' or ')}`] : task.map((one) => `before you write or change ${one}`)),
    ...(has('drey') || has('manual') ? ['before you answer a question about Drey or about what you can do in it'] : []),
  ];
  const when = before.length === 0 ? 'before you do what its line names' : before.join(', and ');
  return `Read the matching guide ${when}: do not answer from memory, the owner can change how things are set up.`;
}

/** The part of a prompt that names the guides and says when to read one; empty without a guide. Prompt text. */
export function guideBlock(guides: readonly GuideEntry[]): string {
  if (guides.length === 0) {
    return '';
  }
  const has = (wanted: string): boolean => guides.some(({ id }) => id === wanted);
  return [`Guides hold instructions about Drey and its plugins. ${GUIDE_READ_TOOL} reads one by its id:`, guideLines(guides), readFirst(has)].join('\n');
}
