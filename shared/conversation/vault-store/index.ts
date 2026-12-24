/**
 * The chat-note store over a vault's ports (ADR-0048, ADR-0133): an entry of its own, beside the conversation
 * barrel, because it carries `yaml` and the note writer, which the window's bundle must not get through that barrel.
 */
export { type ChatNoteVaultPorts, VaultChatNoteStore } from './vault-chat-note-store';
