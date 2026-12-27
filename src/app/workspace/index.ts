/**
 * `src/app/workspace` — the workspaces in the renderer (ADR-0116, req-494):
 * the service, the workspaces' signs and marks, the project's switcher with
 * its menu (ADR-0149), the New workspace… dialog
 * (no conversion of plain vaults, owner 2026-11-23).
 */
export { WorkspaceService, type AddWorkspaceOutcome } from './workspace.service';
export { SESSION_KEY, backupsNamedIn, copiesNamedOutside } from './shared-layout';
export { WorkspaceSwitcher } from './workspace-switcher';
export { WorkspaceTile } from './workspace-tile';
export { WorkspaceMark } from './workspace-mark';
export { workspaceInitial, DEFAULT_WORKSPACE_COLOR } from './workspace-initials';
export { WorkspaceStatesService, markOf, type WorkspaceMarkKind } from './workspace-states.service';
export { NewWorkspaceDialog } from './new-workspace-dialog';
export { NewPluginDialog } from './new-plugin-dialog';
export { NewPluginService } from './new-plugin.service';
export { NoDocument } from './no-document';
export { piaRuleKeyFor, piaSourceKey } from './pia-rule-key';
