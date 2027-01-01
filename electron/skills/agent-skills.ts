import * as path from 'node:path';
import { SkillsForAgents } from '../../packages/drey-service/src/skills-for-agents';
import type { RegisteredSkills, RuledWorkspace } from '../../packages/workspace/src/registered';
import type { ModelSkills, PluginSkills } from '../../shared/plugin-api/skills';
import { skillRecordsFile } from '../../shared/skills';
import { SkillUsersRegistry } from './skill-users';

export interface AgentSkillsPorts {
  /** Where the store keeps the versions in use. */
  readonly root: string;
  /** The file with the packages he agreed to. */
  readonly agreed: string;
  /** The folders with the skills that running plugins bring. */
  readonly brought: () => NonNullable<RegisteredSkills['brought']>;
  readonly listWorkspaces: () => readonly RuledWorkspace[];
  readonly promptsDirOf: (vaultId: string) => string;
  readonly reader: ModelSkills;
  readonly changed: () => void;
}

/** The skills for agents (ADR-0235): `ctx.skills` whole, who has one, and the workspaces as Drey Service gets them, which reads the versions in use and the marks by itself and is told here where they lie. */
export function createAgentSkills({ root, agreed, brought, listWorkspaces, promptsDirOf, reader, changed }: AgentSkillsPorts): { readonly plugin: PluginSkills; readonly users: SkillUsersRegistry; readonly registered: () => readonly RuledWorkspace[] } {
  const registered = (): readonly RuledWorkspace[] =>
    listWorkspaces().map((workspace) => {
      const main = workspace.sources.find(({ kind }) => kind === 'main');
      return main === undefined ? workspace : { ...workspace, skills: { folder: promptsDirOf(main.vaultId), records: path.join(root, skillRecordsFile(main.vaultId)), agreed, brought: brought() } };
    });
  const users = new SkillUsersRegistry(changed);
  const agents = new SkillsForAgents(async () => registered());
  return { users, registered, plugin: { ...reader, forAgents: () => agents.forAgents(), forAgent: (folder, workspace) => agents.forAgent(folder, workspace), registerUsers: (source) => users.register(source) } };
}
