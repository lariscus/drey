/**
 * `@drey/workspace` (ADR-0116): the workspace definition's format — types,
 * parser, writer, ids and source paths. The core writes through it; the
 * tickets engine and Drey Service read through it. Also here: the deny list,
 * the memory files and the note history, which Drey and the service share.
 * It imports no Electron and no plugin code. From Drey it takes pure modules
 * of `shared/` only, so far for the note history: they go along when the
 * crew moves into its own repository.
 */
export * from './workspace';
export { definitionUnreadable, fileUnreadable, foldersUnreadable, headerUnreadable } from './definition-problems';
export { isWorkspaceId, mintWorkspaceId } from './workspace-id';
export { parseWorkspace, writtenKeys, type WorkspaceFallback } from './parse-workspace';
export { FOLDER_KEYS, serializeWorkspace } from './serialize-workspace';
export * from './language';
export { isAbsoluteSourcePath, resolveSourcePath, writeSourcePath } from './source-path';
export { WORKSPACES_KEY, parseRegisteredWorkspaces, unreadWorkspaces, workspacesUnread, type RegisteredSource, type RegisteredWorkspace, type RuledWorkspace } from './registered';
export { NOTE_FOLDER_KEYS, readMainFolderPath, type MainFolderPathReading, type NoteFolderKey, type NoteFolders } from './note-folders';
export { checkDocsFolder } from './docs-folder';
export { DEFAULT_CHATS_DIR, isUnderChatsDir, normalizeChatsDir, readChatsDir, type ChatsDirReading } from './chats-folder';
export { denyBelow } from './deny/deny-below';
export { DenyList, type DenyKind, type PlacedDeny } from './deny/deny-list';
export { ReadGate, type ReadEntry, type ReadRefusal, type ReadRefusalKind } from './deny/read-gate';
export {
  PIA_ACCESS_DEFAULT,
  PIA_ACCESS_INITIAL,
  PIA_ACCESS_STATES,
  PIA_MAIN_SOURCE,
  compactPiaAccess,
  isPiaAccessInitial,
  piaAccessKey,
  piaAccessOf,
  piaFolderPath,
  piaFolderRules,
  piaUnreadable,
  applyPiaChange,
  piaChangeOutdated,
  type PiaChange,
  readPiaAccess,
  withPiaDefault,
  withPiaFolder,
  withPiaSource,
  type PiaAccess,
  type PiaAccessState,
  type PiaFolderRule,
} from './pia-access';
export { ALL_FOREIGN, applyForeignChange, foreignKeysOf, foreignUnreadable, marksOf, type ForeignChange } from './foreign-marks';
export {
  applyMarkChanges,
  marksOfSource,
  piaThrough,
  piaWithSource,
  piaWithoutSource,
  relativeInside,
  type PlacedSource,
} from './pia-places';
export { DENY_PATTERNS_MAX, DENY_PATTERN_MAX_LENGTH, denyUnreadable, readDenyPattern, type DenyPatternReading } from './deny/deny-pattern';
export { BUILT_IN_CREDENTIAL_FOLDERS, BUILT_IN_DENIED_FOLDERS, BUILT_IN_DENIED_SECRETS } from './deny/built-in-deny';
export { RUN_DENY_NAMES, RUN_DENY_UNLESS_SOURCE, runDenyFormsOf, type RunDenyForms } from './deny/run-forms';
export * from './memory/memory-entry';
export { entryOfDraft, insightText, parseMemoryEntry, serializeMemoryEntry } from './memory/memory-file';
export * from './memory/memory-lessons';
export { MEMORY_INDEX_HEAD, memoryIndexLine, memoryIndexOf, type MemoryIndex } from './memory/memory-index';
export { daysBetween, isFreshMemory, isUnusedMemory, memoryOrder, overCapMemory } from './memory/memory-rank';
export { MEMORY_DREAM_LOG_MAX, archivedMemory, dreamDue, newSinceDream, parseDreamLog, serializeDreamLog, type MemoryArchiveWhy, type MemoryDreamRecord } from './memory/memory-dream';
