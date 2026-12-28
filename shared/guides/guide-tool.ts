import type { ToolSpec } from '../llm';

/** The one tool that reads a guide (ADR-0175). */
export const GUIDE_READ_TOOL = 'guide_read';

/** The tool as a model gets it; `list` goes into the description where no prompt carries it (Drey's MCP server). Prompt text. */
export function guideReadSpec(list?: string): ToolSpec {
  return {
    name: GUIDE_READ_TOOL,
    description:
      'Reads one guide: instructions about Drey and its plugins as they are set up now, such as how the owner writes tags. It changes nothing.' +
      (list === undefined ? '' : ` Read the matching one before you write a #tag or a task into a note, or answer a question about Drey.\n${list}`),
    again: 'later',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The id of the guide.' },
        chapter: { type: 'string', description: 'Only for a guide with chapters: the number or the heading of one. Without it such a guide answers with its table of contents.' },
      },
      required: ['id'],
    },
  };
}

/** The guide a call of the tool asks for; empty: its arguments name none. */
export function guideAsked(argsJson: string): string {
  try {
    const { id } = JSON.parse(argsJson || '{}') as { id?: unknown };
    return typeof id === 'string' ? id.trim().toLowerCase() : '';
  } catch {
    return '';
  }
}
