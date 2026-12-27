import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-api';
import type { SkillInTab, SkillPlace, SkillPressOutcome, SkillView } from '../../shared/ipc/skills';
import type { SkillShelf } from '../skills';

export interface SkillsHandlerDeps {
  readonly skills: SkillShelf;
}

/** The owner's skills for the window. `skillsUse` is the one way a version comes into use. */
export function registerSkillsHandlers({ skills }: SkillsHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.skillsList, (): Promise<readonly SkillView[]> => skills.list());
  ipcMain.handle(IPC_CHANNELS.skillsInTab, (_event, at: SkillPlace): Promise<SkillInTab | null> => skills.inTab(at));
  ipcMain.handle(IPC_CHANNELS.skillsUse, (_event, at: SkillPlace, seen: string): Promise<SkillPressOutcome> => skills.press(at, seen));
  ipcMain.handle(IPC_CHANNELS.skillsByItself, (_event, at: SkillPlace, byItself: boolean): Promise<void> => skills.setByItself(at, byItself));
}
