import type { ToolSpec } from '../../../shared/llm';
import { BUILD_TOOL_NAME } from './build-tool.js';
import { CREW_REQUEST_TOOL_NAME } from './crew-tool.js';
import { FORGET_TOOL, MEMORY_SEARCH_TOOL, REMEMBER_TOOL } from './memory-tools.js';
import { NEEDS_WEB_TOOL_NAME } from './needs-web-tool.js';
import { QUESTION_TOOL_NAME } from './question-tool.js';
import { FILE_REPORT_TOOL } from './report-tool.js';
import { SKILL_DRAFT_TOOL } from './skill-draft-tool.js';
import { TASKS_LIST_TOOL_NAME } from './tasks-tool.js';
import { SKILL_READ_TOOL } from './turn-skills.js';
import { OPEN_TOOL_NAME } from '../shared/open.js';
import { PROPOSE_VIEW_TOOL_NAME } from './view-tool.js';

/**
 * What a tool of the Assistant's own rests on. `reads`: it changes nothing. `card`: it puts something before the owner, and
 * his click does it. `memory`: the memory is one for all profiles, and he sees each line with Undo. `notes`: the right to
 * notes. `plugin`: the plugin behind it.
 */
export type ToolGate = 'reads' | 'card' | 'memory' | 'notes' | 'plugin';

/** One without a row is not offered and does not run. */
export const OWN_TOOL_GATES: Readonly<Record<string, ToolGate>> = {
  [TASKS_LIST_TOOL_NAME]: 'reads',
  template_list: 'reads',
  template_read: 'reads',
  template_write: 'notes',
  template_delete: 'notes',
  [CREW_REQUEST_TOOL_NAME]: 'plugin',
  [BUILD_TOOL_NAME]: 'plugin',
  [PROPOSE_VIEW_TOOL_NAME]: 'card',
  [QUESTION_TOOL_NAME]: 'card',
  [OPEN_TOOL_NAME]: 'reads',
  [SKILL_READ_TOOL]: 'reads',
  [SKILL_DRAFT_TOOL]: 'notes',
  [FILE_REPORT_TOOL]: 'notes',
  [MEMORY_SEARCH_TOOL]: 'reads',
  [REMEMBER_TOOL]: 'memory',
  [FORGET_TOOL]: 'memory',
  [NEEDS_WEB_TOOL_NAME]: 'reads',
};

export interface RightsNow {
  readonly notes: 'off' | 'confirm' | 'auto';
  /** Whether the profile may use the plugin behind `build` and `crew_request`. */
  readonly plugin: boolean;
}

/** Why a tool does not run with the rights as they are now; null: it may. */
export function ownToolRefusal(name: string, { notes, plugin }: RightsNow): string | null {
  const gate = Object.hasOwn(OWN_TOOL_GATES, name) ? OWN_TOOL_GATES[name] : undefined;
  if (gate === undefined) {
    return `Error: there is no tool "${name}" in this call.`;
  }
  const closed = (gate === 'notes' && notes === 'off') || (gate === 'plugin' && !plugin);
  return closed ? `Error: the profile that answers may not do this, so ${name} does not run. Nothing was changed. Say what is left to do.` : null;
}

export const ownTools = (specs: readonly ToolSpec[], rights: RightsNow): readonly ToolSpec[] => specs.filter(({ name }) => ownToolRefusal(name, rights) === null);
