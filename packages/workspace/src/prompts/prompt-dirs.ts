import type { RegisteredWorkspace } from '../registered';
import type { PromptLayerDirs } from './prompt-layers';

/**
 * Where the two layers live (req-842): `.drey/prompts/` in the *New workspaces in* folder for the
 * owner's personal layer, the same folder under a workspace's main folder for the workspace layer, beside
 * `.drey/workspace.md` (ADR-0116). The workspace package owns the paths under `.drey/`.
 */
export const PROMPTS_FOLDER = '.drey/prompts';

/**
 * The engine config key that carries this device's personal layer folder (absolute) to the engine, which does not
 * know the per-device workspace config; Drey pushes it beside `workspaces.registered`. null = no layer.
 */
export const PERSONAL_PROMPTS_KEY = 'prompts.personal';

function under(dir: string): string {
  return `${dir.replace(/[\\/]+$/, '')}/${PROMPTS_FOLDER}`;
}

/** The personal layer's folder; null before the first workspace (no *New workspaces in* yet). */
export function personalPromptsDir(newWorkspacesIn: string | null): string | null {
  return newWorkspacesIn === null || newWorkspacesIn.trim() === '' ? null : under(newWorkspacesIn);
}

/** A workspace's layer folder, under its main folder; null when it has none. */
export function workspacePromptsDir(workspace: Pick<RegisteredWorkspace, 'sources'> | null | undefined): string | null {
  const main = workspace?.sources.find((source) => source.kind === 'main');
  return main === undefined ? null : under(main.path);
}

/**
 * The folders for a call. An id: that workspace's. Not given: the active one's, for a conversation, which happens in
 * the open workspace. null: the call belongs to no workspace, and the open one's wording is not for it.
 */
export function promptLayerDirs(personal: string | null, workspaces: readonly RegisteredWorkspace[], workspaceId?: string | null): PromptLayerDirs {
  const workspace = workspaceId === undefined ? workspaces.find((entry) => entry.active) : workspaces.find((entry) => entry.id === workspaceId);
  return { personal, workspace: workspacePromptsDir(workspace) };
}
