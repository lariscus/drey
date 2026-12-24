/**
 * IPC contract, conversation part (req-878, ADR-0133) (`shared/ipc-api.ts` is the barrel): a turn on a responder
 * registered in main, its Stop, and what streams in while it runs.
 */
import type {
  AdmittedAttachments,
  TurnAttachment,
  TurnSelectionFile,
  ChatAnnotations,
  ChatCut,
  ChatNoteConversation,
  ConversationPrivacy,
  ConversationMeta,
  TurnRequest,
  TurnResult,
  TurnSinkEvent,
} from '../conversation';

export type {
  TurnRequest,
  TurnResult,
  TurnSinkEvent,
  TurnStep,
  AdmittedAttachments,
  RefusedAttachment,
  TurnAttachment,
  TurnSelectionFile,
  ChatAnnotations,
  ChatCut,
  ChatNoteConversation,
  ConversationPrivacy,
  ConversationMeta,
} from '../conversation';

export interface ConversationIpc {
  /**
   * Runs one turn on the main responder `responderId`; never rejects (a failure is the result's `error`). D-312:
   * `caller` is the plugin whose `startTurn` this is, stamped by the window's plugin host; absent = the base.
   */
  conversationTurn(responderId: string, turn: TurnRequest, caller?: string): Promise<TurnResult>;
  /** Stop for the turn `turnId`; also before it started. Answers whether a running turn was aborted. */
  conversationCancel(turnId: string): Promise<boolean>;
  /**
   * req-944: which of a turn's attachments may ride, each as main read it (a file's text is main's; one in an excluded
   * folder, on the deny list or out of the vault is left out). A turn on a target runs in the window and asks first.
   * SDK 1.189 (ADR-0141): `targetId` names the target, so main admits for the reader its plugin registered.
   */
  conversationAdmit(attachments: readonly TurnAttachment[], selections?: readonly TurnSelectionFile[], targetId?: string): Promise<AdmittedAttachments>;
  /**
   * D-293 (ADR-0141): whether chat `chatId` of the target `targetId` has read *Private* content, as its owner registered
   * it (SDK 1.199). Never rejects: `unknown` where nobody can say.
   */
  conversationPrivacy(targetId: string, chatId: string): Promise<ConversationPrivacy>;
  /**
   * req-945: the base's chat notes — the list (most recently active first), one note, and its truncation from a turn
   * on (a restart). An id outside the chats folder rejects. A desk call: nothing remote reaches these. D-313: a
   * truncation names the words of every turn it cuts, as shown, and answers `moved`, cutting nothing, when the note
   * from that index on no longer holds exactly them.
   */
  conversationChatsList(): Promise<ConversationMeta[]>;
  conversationChatsRead(id: string): Promise<ChatNoteConversation>;
  conversationChatsTruncate(id: string, turnIndex: number, shown: readonly string[]): Promise<ChatCut>;
  /** req-945: what the responder that owns the chat note adds to it (validated); null when nothing. Never rejects. */
  conversationChatsAnnotations(responderId: string, id: string): Promise<ChatAnnotations | null>;
  /** What a running turn streams (`delta`, `reasoning`, `step`); returns the unsubscribe. */
  onConversationSink(listener: (event: TurnSinkEvent) => void): () => void;
}
