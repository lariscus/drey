/**
 * `src/app/conversation` — the conversation core's renderer half (ADR-0133): today the responders and their turns
 * (req-878), the context providers (req-883), the composer's docking points (req-881); the base's conversation host, which
 * draws every conversation, the Assistant's chat too (req-938, req-945); the vaults a turn reaches (every vault of the
 * workspace in front; the Vault chip was removed, owner 2026-12-20).
 */
export { ConversationTurnsService, liveDocOf, type ConversationTurnsBackend } from './conversation-turns.service';
export { ConversationChatsService, type ConversationChatsBackend } from './conversation-chats.service';
export { ModelConversations, type ModelConversationsDeps } from './model/model-conversations';
export { ConversationPartsService, type ConversationHostParts } from './conversation-parts.service';
export { ComposerRegistryService } from './composer-registry.service';
export { CardRenderersService } from './card-renderers.service';
export { CHANGED_NOTE_CARD, type ChangedNoteData } from './model/changed-notes';
export { CONVERSATION_PANEL, activateConversationHost, registerLookCard } from './host';
export { TurnVaultsService, type TurnVaultsPorts } from './turn-vaults.service';
export { BASE_DOCUMENT, BASE_SELECTION, ConversationContextService, type BaseContextSources } from './conversation-context.service';
export type { DraftDisk } from './host';
export { ComposerChipsService } from './composer-chips.service';
export type { ConversationPanelApi, PanelConversations } from './panel-api';
