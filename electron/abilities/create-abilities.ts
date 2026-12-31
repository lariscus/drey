/** The abilities wired to Drey: its guides, its read point, its questions to the owner, its MCP server. */
import type { AppConfig } from '../../shared/app-config';
import { abilityApprovalKey, abilityApprovalSource } from '../../shared/config/ability-approval';
import type { ToolApprovalRequest } from '../../shared/ipc-api';
import type { TurnProject } from '../conversation';
import type { GuideRegistry } from '../guides';
import type { PluginMcpTools, VaultTools } from '../mcp';
import { Abilities, type AbilitiesPorts } from './abilities';

export interface AbilityWiring {
  readonly config: () => AppConfig;
  readonly guides: Pick<GuideRegistry, 'register' | 'list'>;
  readonly mcp: Pick<PluginMcpTools, 'register' | 'unregister'>;
  readonly project: Pick<TurnProject, 'in' | 'listVaults' | 'workspaceId'>;
  readonly vaultTools: Pick<VaultTools, 'askOutside'>;
  readonly approve: (request: Omit<ToolApprovalRequest, 'id'>, signal: AbortSignal) => Promise<boolean>;
  readonly judge: AbilitiesPorts['judge'];
  readonly pictures: NonNullable<AbilitiesPorts['pictures']>;
  readonly mayUse: (pluginId: string) => boolean;
  readonly reserved: ReadonlySet<string>;
  readonly log: (message: string) => void;
}

export function createAbilities({ config, guides, mcp, project, vaultTools, approve, judge, pictures, mayUse, reserved, log }: AbilityWiring): Abilities {
  return new Abilities({
    reserved,
    mcp,
    judge,
    pictures,
    mayUse,
    log,
    vaults: () => project.listVaults(),
    workspaceId: () => project.workspaceId(),
    inWorkspace: (id, work) => project.in(id, () => work(project.listVaults().map((vault) => vault.id))),
    guide: (pluginId, guide) => {
      const known = guides.list().some(({ id }) => id === guide.id);
      const off = guides.register(pluginId, guide);
      return !known && guides.list().some(({ id }) => id === guide.id) ? off : null;
    },
    askOwner: (call, foreign) => vaultTools.askOutside({ tool: call.tool, args: { ...call.args } }, foreign),
    askWorld: async ({ ability, source, tool, title, args, once, away, foreign }, signal) =>
      (!once && config().tools.abilities[abilityApprovalKey(ability, tool)]?.approval === 'allow') ||
      (away !== true && (await approve({ source: abilityApprovalSource(ability, tool), sourceName: `${source}: ${title}`, names: { tool: title, plugin: source }, tool, args: { ...args }, ...(once ? { once: true, foreign } : {}) }, signal))),
  });
}
