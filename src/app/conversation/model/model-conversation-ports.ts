import type {
  ChatAnnotations,
  ChatCut,
  ChatNoteView,
  TurnHandle,
  TurnRequest,
  TurnSink,
} from '../../../../shared/conversation';
import type { I18n } from '../../../../shared/i18n';
import type { ChatList } from './chat-list';

/** What a model conversation is run on; `ModelConversations` wires it, a spec hands fakes. */
export interface ModelConversationPorts {
  readonly list: ChatList;
  read(chat: string): Promise<ChatNoteView>;
  /**
   * Cuts the note from the owner's message at `turnIndex`, only while the note from there on is still `shown`, turn for
   * turn (D-313; `moved`: nothing was cut); the others who show it hear of a cut (`by` = the conversation that cut).
   */
  truncate(chat: string, turnIndex: number, shown: readonly string[], by: string): Promise<ChatCut>;
  annotations(chat: string): Promise<ChatAnnotations | null>;
  start(turn: TurnRequest, sink: TurnSink): TurnHandle;
  /** A chat note was written, by a turn of whomever or by a restart of the conversation `by`. */
  onWritten(listener: (chat: string, by?: string) => void): () => void;
  /** It is gone: nothing holds it any more. */
  disposed?(): void;
  llmEnabled(): boolean;
  readonly t: I18n['t'];
}
