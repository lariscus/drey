import type { PluginI18nApi } from '../../../shared/plugin-api/renderer';
import { glyphOfPriority, type TaskPriority } from '../shared/tasks.js';

let translate: PluginI18nApi['t'] | null = null;

/** The host's catalog lookup, installed at activation: the editor's pickers and completion have no `api` of their own. */
export function useTaskText(t: PluginI18nApi['t']): void {
  translate = t;
}

export function taskText(key: Parameters<PluginI18nApi['t']>[0]): string {
  return translate === null ? key : translate(key);
}

/** A level's glyph and name. */
export function priorityLabel(level: TaskPriority): string {
  return `${glyphOfPriority(level)} ${taskText(`tasks.panel.priority.${level}` as Parameters<typeof taskText>[0])}`;
}
