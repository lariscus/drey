/**
 * `electron/workspace` — the workspaces this device knows (ADR-0116,
 * req-494): the per-device config, the catalog of definitions, the
 * manager that hands the vault manager its sources.
 */
export { WorkspaceManager } from './workspace-manager';
export { WorkspaceGit } from './workspace-git';
export type { FolderMarks, FolderStep } from './access-marks';
