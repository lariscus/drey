/** The conversation core's main half (ADR-0133): the base's chat-note store (req-877) and the title service (req-874). */
export { CHAT_NOTE_WRITE_ORIGIN, createChatNoteStore, type ChatNoteStoreDeps } from './chat-note-store';
export { ConversationTitleService, type TitleConnection, type TitleServiceDeps } from './title-service';
export { TurnProject, type ProjectPorts } from './turn-project';
export { TurnProfiles, type ProfileRight, type TurnProfilePorts } from './turn-profile';
export { chatJudge, type JudgeChat } from './chat-judge';
export { OwnerChatsDoor } from './owner-chats';
export { ConversationTurns } from './conversation-turns';
export { TargetPrivacy } from './target-privacy';
export { ANNOTATE_TIMEOUT_MS, ConversationChats, type ConversationChatsPorts } from './conversation-chats';
export { AttachmentGate, type AdmitOptions, type AttachmentGatePorts } from './attachment-gate';
export { ConversationTools, mcpProviderOf, registerToolGroup, type CallGroupTools, type GroupRequest, type ToolGroupTargets } from './conversation-tools';
export { closedFor, failure, fromPrivatePlace, judgeIn, recordClosed } from '../../shared/node/attachment-judge';
export { chatNotesFor } from './plugin-chat-notes';
