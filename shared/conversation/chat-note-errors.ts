/**
 * The chat-note store's errors a window has to recognise. Apart from the store, which parses YAML: a plugin
 * renderer imports this file at runtime and may import no package (ADR-0044 rule 1).
 */

/** The words the error opens with, which survive the IPC (its class does not): a window tells the owner in its words. */
export const NOT_IN_CHATS_FOLDER = 'Not a note of the chats folder';

/** Whether an error that crossed the IPC is {@link NotInChatsFolderError} — a chat open while the chats folder changed. */
export function isNotInChatsFolder(error: unknown): boolean {
  return (error instanceof Error ? error.message : String(error)).includes(NOT_IN_CHATS_FOLDER);
}

/** Review of req-944: a chat-note id names a note of the chats folder — never a path that climbs, a drive or another folder. */
export class NotInChatsFolderError extends Error {
  constructor(path: string) {
    super(`${NOT_IN_CHATS_FOLDER}: ${path}`);
    this.name = 'NotInChatsFolderError';
  }
}
