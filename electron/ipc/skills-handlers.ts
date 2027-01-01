import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-api';
import type { SkillInTab, SkillPlace, SkillPressOutcome, SkillSeen, SkillUsers, SkillView } from '../../shared/ipc/skills';
import { packageOfPlace } from '../../shared/agent-plugins';
import type { AgentPlugins } from '../agent-plugins';
import type { SkillShelf, SkillUsersRegistry } from '../skills';

export interface SkillsHandlerDeps {
  readonly skills: SkillShelf;
  readonly skillUsers: SkillUsersRegistry;
  readonly agentPlugins: AgentPlugins;
}

/** The owner's skills for the window. `skillsUse` is the one way a version comes into use. */
export function registerSkillsHandlers({ skills, skillUsers, agentPlugins }: SkillsHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.skillsList, (): Promise<readonly SkillView[]> => skills.list());
  ipcMain.handle(IPC_CHANNELS.skillsInTab, (_event, at: SkillPlace): Promise<SkillInTab | null> => skills.inTab(at));
  ipcMain.handle(IPC_CHANNELS.skillsUse, (_event, at: SkillPlace, seen: SkillSeen): Promise<SkillPressOutcome> => skills.press(at, seen));
  ipcMain.handle(IPC_CHANNELS.skillsUsers, (): Promise<SkillUsers | null> => skillUsers.all());
  ipcMain.handle(IPC_CHANNELS.skillsByItself, (_event, at: SkillPlace, byItself: boolean): Promise<void> => (packageOfPlace(at.vaultId) === null ? skills : agentPlugins).setByItself(at, byItself));
}
