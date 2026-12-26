/**
 * req-551: the Assistant's one crew tool, attached while a plugin with a crew is there. Tickets, runs and
 * errands are the crew's; a request for one reaches this tool, and its answer is the crew's own sentence for it
 * (`AskRequest.crewAnswer`), which the model passes on.
 */
import type { ToolSpec } from '../../../shared/llm';

export const CREW_REQUEST_TOOL_NAME = 'crew_request';

/**
 * The tool's definition. `withBuild` (req-684): the call also carries `build`, so building is left out of
 * this tool's words — one request, one tool.
 */
export function crewRequestSpec(withBuild: boolean): ToolSpec {
  const work = withBuild ? '' : 'build a concept or an order, ';
  return {
    name: CREW_REQUEST_TOOL_NAME,
    description: `Hand work to the crew: ${work}create or change a ticket, start, stop or steer a run, run an errand, ask about the board. Call it for any such request; its answer is the reply to the owner, given as it stands.`,
    parameters: {
      type: 'object',
      properties: { request: { type: 'string', description: "The owner's request in a few words." } },
      required: ['request'],
    },
  };
}
