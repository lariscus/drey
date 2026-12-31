/**
 * The conversation core's shared half (ADR-0133): the model, the store port, the chat-note store's contract and
 * the chat-note grammar (ADR-0048). The store's implementation over vault ports is in `./vault-store`, an entry of its
 * own: its frontmatter writer carries `yaml`. A plugin renderer imports the whole grammar from `./chat-note`.
 */
export { afterWriteLine, afterWriteReason } from './after-write-line';
export {
  IMAGE_DATA_MAX_BYTES,
  IMAGE_DATA_MAX_COUNT,
  IMAGE_DATA_TOTAL_BYTES,
  IMAGE_DATA_TYPES,
  type AdmittedAttachments,
  ATTACHMENT_TEXT_LIMIT,
  ATTACHMENT_TRUNCATED,
  attachmentKey,
  attachmentPath,
  type AttachmentRefusal,
  type FileAttachment,
  type ImageAttachment,
  type ImageDataAttachment,
  parseTurnAttachment,
  parseTurnAttachments,
  REFUSAL_KEYS,
  type RefusedAttachment,
  refusedNotice,
  type ScratchAttachment,
  sortTurnAttachments,
  truncateAttachmentText,
  type TurnAttachment,
  turnAttachments,
  type TurnSelectionFile,
} from './attachments';
export { type ChatAnnotations, parseChatAnnotations } from './chat-annotations';
export {
  spokenChat,
  type SpokenChat,
  type SpokenTurn,
  type ChatBuildMeta,
  type ChatPageMeta,
  type ChatSkillMeta,
  type ChatNewsMeta,
  newsSaid,
  newsText,
  dayOfChat,
  isUnasked,
  type ChatNoteTurn,
  type ChatNoteView,
  type ChatCardEntry,
  type ChatMemoryEntry,
  type ChatToolEntry,
  type ChatTurnUsage,
  EDIT_PROPOSAL_MARKER,
  parseChatNote,
  readChatNoteFrontmatter,
} from './chat-note';
export { isNotInChatsFolder, NotInChatsFolderError } from './chat-note-errors';
export {
  CHAT_NOTE_STORE_ID,
  type ChatCut,
  type ChatNoteConversation,
  type ChatNotePatch,
  type ChatNoteStore,
  holdsShown,
} from './chat-note-store';
export type { ComposerChip, ComposerChipState, ComposerSelection, MentionItem, MentionSource } from './composer-chips';
export type { ComposerContext, SlashItem, SlashSection, SlashSource } from './composer';
export { keyOfThing, thingOfKey, type ThingRef } from './thing-key';
export { contextChipId, type ContextChipId, NOTE_CHIP, SELECTION_CHIP } from './context-chips';
export {
  BASE_DOCUMENT_CONTEXT,
  BASE_SELECTION_CONTEXT,
  BLOCK_DATA_MAX,
  type BlockData,
  type ContextBlock,
  type ContextDraft,
  type ContextProvider,
  documentBlock,
  missingContextBlock,
  parseBlockData,
  selectionBlock,
} from './context';
export { type ConversationPrivacy, parseConversationPrivacy } from './conversation-privacy';
export {
  buildTitleUserMessage,
  type ConversationTitleOutcome,
  type ConversationTitleRequest,
  type ConversationTitles,
  parseConversationTitle,
  TITLE_MAX_OUTPUT_TOKENS,
  TITLE_SYSTEM,
  type TitledStore,
} from './conversation-title';
export type { ConversationMeta } from './conversation';
export {
  DEFAULT_RESPONDER_ID,
  MODEL_ACTION,
  type ModelAsk,
  type ModelAskOptions,
  type ModelChatPlace,
  type ModelRunningTurn,
  type ModelTurn,
  type ModelTurnParts,
  type RunningTool,
  type StreamingTurn,
} from './model-conversation';
export { FOREIGN_UNRECORDED, PRIVATE_UNRECORDED } from './private-unrecorded';
export { deskTurn, remoteTurn, scopedTurn } from './remote-turn';
export type {
  AfterWriteFailure,
  AfterWriteStep,
  ConversationModels,
  ModelOption,
  ConversationRef,
  ConversationResponder,
  ModelChoice,
  ResponderImpl,
  TurnDeclined,
  TurnHandle,
  TurnRequest,
  TurnResult,
  TurnSink,
  TurnSinkEvent,
  TurnStep,
  WaitingPicture,
} from './responder';
export {
  type AdaptedTarget,
  attachedText,
  refusedImageData,
  responderOfTarget,
  runTargetTurn,
  runWholeTurn,
} from './target-responder';
export { firstLine, formatArguments, hiddenWriteEntries, summarizeArguments } from './tool-text';
export { namedOnly, readableByName, ridesAlong } from './named-file';
export { readablePath } from './readable-path';
export { isAbsoluteNotePath, parseTurnNote, type TurnNote } from './turn-note';
export { unreadCard } from './unread-card';
