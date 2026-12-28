/**
 * The tools an ability marked `mcp`, on Drey's MCP server (ADR-0204). The other program asks its user before a call by
 * itself, so Drey asks only before a deletion and where the plugin wants every call asked.
 */
import { randomUUID } from 'node:crypto';
import { checkToolArgs } from '../../shared/llm';
import type { AbilityArgs, PluginMcpToolProvider, PluginMcpToolResult } from '../../shared/plugin-api';
import type { RegisteredAbility } from './ability-registry';
import { askedOfProgram, natureOf } from './ability-rule';
import { AbilityGone, runAbility, specOf, type OwnedTool } from './ability-run';
import type { TextJudge } from './judged-text';

export interface ProgramPorts extends TextJudge {
  /** Asks the owner; null: he agreed, else what the program reads. */
  readonly askOwner: (call: { readonly tool: string; readonly args: AbilityArgs }, foreign: readonly string[]) => Promise<string | null>;
  readonly workspaceId: () => string | null;
}

export function programTools(ports: ProgramPorts, owner: RegisteredAbility): PluginMcpToolProvider {
  const tools = owner.tools.filter(({ mcp }) => mcp !== undefined);
  return {
    tools: () => tools.map(specOf).map(({ name, description, parameters }) => ({ name, description, inputSchema: { type: 'object', properties: parameters.properties, ...(parameters.required === undefined ? {} : { required: parameters.required }) } })),
    call: async (name, raw, foreign = []) => {
      const tool = tools.find((one) => one.name === name);
      return tool === undefined ? { text: `Error: there is no tool "${name}".`, isError: true } : answered(ports, { owner, tool }, raw, foreign);
    },
  };
}

async function answered(ports: ProgramPorts, one: OwnedTool, raw: AbilityArgs, foreign: readonly string[]): Promise<PluginMcpToolResult> {
  const checked = checkToolArgs(specOf(one.tool), JSON.stringify(raw));
  if (!checked.ok) {
    return { text: checked.error, isError: true };
  }
  const { args } = checked;
  const nature = natureOf(one.tool, args);
  const refusal = askedOfProgram(nature) ? await ports.askOwner({ tool: one.tool.name, args }, foreign) : null;
  if (refusal !== null) {
    return { text: refusal, isError: true };
  }
  const facts = { id: randomUUID(), from: 'program' as const, foreign, workspaceId: ports.workspaceId(), vaultIds: ports.vaults().map(({ id }) => id), mayReadPrivate: false };
  try {
    const { judged, failed } = await runAbility(ports, one, args, { facts, stop: new AbortController().signal, nature });
    return { text: judged.text, foreign: judged.foreign, ...(failed ? { isError: true } : {}) };
  } catch (error) {
    if (error instanceof AbilityGone) {
      return { text: `Error: ${one.owner.ability.name} was switched off. A call that was running may have been done.`, isError: true };
    }
    throw error;
  }
}
