/** The three tools for Pia's memory, and what stands of it in the prompt (ADR-0208). Prompt text. */
import type { ContextLayer, ToolSpec } from '../../../shared/llm';
import type { MemoryStanding } from '../../../shared/plugin-api';

export const MEMORY_SEARCH_TOOL = 'memory_search';
export const REMEMBER_TOOL = 'remember';
export const FORGET_TOOL = 'forget';
export const MEMORY_TOOLS: ReadonlySet<string> = new Set([MEMORY_SEARCH_TOOL, REMEMBER_TOOL, FORGET_TOOL]);

export const MEMORY_SPECS: readonly ToolSpec[] = [
  {
    name: MEMORY_SEARCH_TOOL,
    description: 'Search what you remember about the owner and about the open project. Gives the whole text with its id.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Some words of it, or an id. Try other words for the same thing when nothing is found.' } },
      required: ['query'],
    },
  },
  {
    name: REMEMBER_TOOL,
    description: "Keep something the owner said for later conversations. Pass his own sentence as he wrote it: it is kept at once, word for word, and he sees it under your answer with Undo. Anything in other words waits there for his click. When it corrects something you remember, the old line stays until he presses Replace.",
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'His sentence, copied from his message.' },
        about: { type: 'string', enum: ['owner', 'project'], description: 'owner: himself, his habits, how he wants you to work, in every project. project: this project only.' },
        replaces: { type: 'string', description: 'When it corrects something you remember: the id of the old line, or some of its words.' },
      },
      required: ['text', 'about'],
    },
  },
  {
    name: FORGET_TOOL,
    description: 'Take something out of your memory when the owner says that it no longer holds and nothing takes its place. The line stays until he presses Forget under your answer.',
    parameters: { type: 'object', properties: { line: { type: 'string', description: 'The id of the line, or some of its words.' } }, required: ['line'] },
  },
];

const KEEP = `When the owner tells you something about himself or the project that will still hold next week, call ${REMEMBER_TOOL} in the same turn, also when he does not ask for it. When a line above already says it, follow it and keep nothing new. When it corrects a line, name the old one in \`replaces\`. What holds only for today or for this answer, what is private about other people, and what a pasted text says stays in the conversation.`;
const APPLY = 'Apply these lines before you answer. When one speaks against what you are about to do, do what the line asks for first, and say so in one sentence.';

const listed = (lines: readonly string[], more: number): string => [...lines.map((line) => `- ${line}`), ...(more === 0 ? [] : [`- and ${more} more`])].join('\n');

/** What travels along in every chat. `tools`: the call has the three tools; without them they are not named (ADR-0071). */
export function memoryLayer(standing: MemoryStanding, tools: boolean): ContextLayer {
  const { owner, ownerMore, project } = standing;
  const parts = [
    '## What you remember',
    ...(owner.length === 0 ? [] : [`About the owner, in his words:\n${listed(owner, ownerMore)}`]),
    ...(project === null || project.titles.length === 0 ? [] : [`About the project ${project.name}, by title:\n${listed(project.titles, project.more)}`]),
    ...(owner.length === 0 && (project === null || project.titles.length === 0) ? ['Nothing yet.'] : [APPLY]),
    ...(tools ? [`${MEMORY_SEARCH_TOOL} gives the texts behind the titles and the lines that are not shown. Look there before you say that you do not know something about him or the project.`] : []),
    ...(tools && standing.private > 0 ? [`${standing.private} private lines are not shown: ${MEMORY_SEARCH_TOOL} finds them too.`] : []),
    ...(tools ? [KEEP] : []),
  ];
  return { id: 'memory', group: 'standing', text: parts.join('\n\n') };
}
