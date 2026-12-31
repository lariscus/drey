/**
 * `shared/vault-tools` — the one vault tool set (ADR-0071; moved house in
 * req-167, ADR-0071): names, descriptions, parameters and the
 * tool logic over the `ToolVault` port. Two hosts build it: Drey's main
 * process over `VaultManager` (its own MCP server for other programs and
 * the assistant's tool loop) and Drey Service over the files on disk (the
 * workers' vault MCP, ADR-0094). Import from here, not from a file inside.
 */
export { VAULT_TOOL_NAMES, VaultTools } from './vault-tools';
export { NO_VAULT, fail, ok, refuse } from './types';
export type {
  ApproveAction,
  ConfirmWrite,
  McpTextContent,
  McpToolDef,
  McpToolResult,
  OpenDocs,
  ScopeFile,
  StepKeeper,
  StepSession,
  SuggestSession,
  ToolReach,
  ToolVault,
  VaultCallOptions,
  VaultFileChange,
  VaultToolDeps,
  VaultWriteGrant,
  VaultWriteRule,
} from './types';
export { READ_TOOLS, UNTAGGED_READ_TOOLS, WRITE_TOOLS } from './defs';
export { CHANGING_TOOL_NAMES } from './vault-tools';
export { COMMENT_WRITE_TOOLS } from './comment-defs';
export type { PictureInsert, WebPicture } from './insert-picture';
export { stepSession } from './steps';
export { currentText } from './current-text';
export { GivenTexts } from './given';
export { writeText } from './write-text';
export { errandCall, errandsSeen, type ErrandCall, type ErrandPages } from './errand';
export { suggestSession } from './suggest';
export { ToolScope, cleanPath } from './scope';
export { closedRefusal, type ClosedToTools } from './closed';
export { globToRegExp } from './list';
export { UNLISTED_READS_AS, accessReach, decideAccess, fromPrivate, gateFolder, hasPrivateRule, isClosed, judgedBelow, linkIntoPrivate, mayReadVault, moveAsks, piaForReader, readsPrivate, rightOf, routeReadsPrivate, vaultAccessOf, writeAsks } from './access';
export type { HarnessRouteReach, PrivateReach } from './access';
export type { AccessDecision, AccessReach, AccessWorkspace, VaultAccess, VaultRight } from './access';
export { folderAccessOf } from './folder-access';
export type { FolderAccess, FolderReader, FolderWorkspace, NeverReadFolder, RuledFolder, UnreadLists } from './folder-access';
export { accessRefusal, FolderRuleError, HAND_OVER_BOUND, gatedLines, gatedPlace, isAccessRefusal, placeUnreadable, reachBlock } from './access-refusals';
export { CONVERSATION_RECORD_REFUSAL, isConversationRecord } from './conversation-record';
export { gatedTasks, heldTask, type TaskDenied, type TaskHold } from './tasks-gate';
export { isMissing, landingOf, linkOutsideReason, nearestRealPlace, pathFormReason, placeUnknownReason } from './write-place';
export type { PresentAt, RealPlace, RealPathOf } from './write-place';
export type { MoveCheck } from './move-check';
export { denyListsOver, neverReadBy, neverReadRefusal } from './never-read';
export { strictestInNotes } from './notes-region';
export { piaAround, placedSources, shutFoldersOf } from './shut-folders';
export { raceSignal } from './write-context';
export { OWN_TABS_SOURCE } from '../web-tab-tools';
export { FOREIGN_SOURCES_MAX, foreignFolderOf, foreignFoldersIn, foreignLabel, foreignRightsOf, foreignWithin, nobodyToAsk, recordsForeign, recordsOwnTabs, withForeignSources } from './foreign';
export { ENDING, pathsIn, placesNamed, type NamedVault } from './named-files';
