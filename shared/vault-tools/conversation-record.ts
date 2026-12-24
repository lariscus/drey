/**
 * A conversation's own record — a chat note in the vault's chats folder, or one of Pia's session files under
 * `tickets/_meta/chat` — holds answers in plain text, a *Private* one among them. While any rule is *Private* the
 * read point reads such a record as *Private* (`ToolScope.isClosedRecord`): closed to a reader without the flag, and
 * a read of it binds the reading conversation.
 */
import { isChatNotePath } from '../structural-folders';

/** Where the engine keeps Pia's chat sessions inside a vault (`CHAT_ROOT` of the tickets engine). */
const SESSIONS = 'tickets/_meta/chat';
const SESSION_ROOT = new RegExp(`^${SESSIONS}(/|$)`, 'i');

/** What a workspace says of the places its conversations lie in. */
export interface RecordPlaces {
  /** The chats folder of the main folder; absent = `chats`. */
  readonly chats?: string;
  readonly ticketStore?: string;
}

/** The folders of a vault its conversations lie in; only the main folder's chats folder has a name of its own. */
export function recordFolders({ chats = 'chats' }: RecordPlaces, main: boolean): string[] {
  return [main ? chats : 'chats', SESSIONS];
}

/** The folders of the ticket store that hold sessions, from its repository's root or its own; none without a store. */
export function storeRecords({ ticketStore: root }: RecordPlaces): { readonly root: string; readonly folder: string }[] {
  return root === undefined ? [] : [SESSIONS, SESSIONS.replace(/^.*?\//, '')].map((folder) => ({ root, folder }));
}

export function isConversationRecord(path: string, chatsDir: string): boolean {
  const clean = path.replace(/\\/g, '/').replace(/^\/+/, '');
  return isChatNotePath(clean, chatsDir) || SESSION_ROOT.test(clean);
}

/** The refusal of reading a conversation record — to the model. */
export const CONVERSATION_RECORD_REFUSAL =
  'Error: chat notes and chat session files are not read by a model not trusted with private folders while a folder is on the Private list: their answers may come from such a folder.';
