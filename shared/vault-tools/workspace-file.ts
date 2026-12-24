/**
 * The workspace file holds the access lists a tool call is judged by, so no caller of the vault tools changes it: not
 * the file, not the `.drey` folder it lies in, not a folder above that one, by name or through a link.
 */
import { WORKSPACE_FILE } from '../../packages/workspace/src/workspace';
import { piaFolderPath } from '../../packages/workspace/src/pia-access';

const [HOME = '', FILE = ''] = WORKSPACE_FILE.toLowerCase().split('/');

/** Whether `path` is a workspace file or the folder of one, at any depth, however Windows spells it. */
export function isWorkspaceFile(path: string): boolean {
  const parts = piaFolderPath(path).toLowerCase().split('/');
  return parts.at(-1) === HOME || (parts.at(-1) === FILE && parts.at(-2) === HOME);
}

export function workspaceFileRefusal(path: string): string {
  return `Error: ${path} belongs to the workspace itself (${WORKSPACE_FILE}) and is changed by no tool. The user changes it in Settings → Workspace.`;
}

/** The refusal of moving the folder `path`, which holds the file `inside`. */
export function holdsWorkspaceFileRefusal(path: string): string {
  return `Error: ${path} holds a workspace file (${WORKSPACE_FILE}) and is moved by no tool. The user can move it in the Files panel.`;
}
