/**
 * Comments on a document that is no note (ADR-0163): what a plugin hands over about a document of its own, and what it
 * is asked to keep. The plugin keeps the comments and decides what sending means; Drey decides who may see and write
 * them. Nothing here confirms, accepts or sends back, so no caller of the comment tools can.
 */

/**
 * Who wrote a message. `owner`: the user, in Drey's window. `program`: a caller of the comment tools; always set by
 * Drey, never by the caller, so a plugin can keep it apart from what the user said. `plugin`: the plugin's own worker.
 */
export type CommentWriter = 'owner' | 'program' | 'plugin';

export interface DocumentMessage {
  readonly id: string;
  /** The name shown with it. */
  readonly author: string;
  /** RFC 3339. */
  readonly at: string;
  /** Plain text. */
  readonly text: string;
  readonly by: CommentWriter;
  /** The user has sent it. Without it, no tool sees a message of the user's. */
  readonly sent?: boolean;
}

export interface DocumentThread {
  readonly id: string;
  /** The `part` of the text it is about; '' = the whole document. */
  readonly part: string;
  /** The heading it was written under, as the user read it: said when the passage is gone. */
  readonly heading: string;
  /** The passage, as it stood; '' = the whole part. */
  readonly quote: string;
  /** Which one it is, counted from 1, where the same words stand in that part more than once; absent: they stood once. */
  readonly occurrence?: number;
  readonly resolved: boolean;
  /** The first message, then the answers. */
  readonly messages: readonly DocumentMessage[];
}

/** One stretch of the document under a heading. */
export interface DocumentText {
  /** Its key, unique in the document and the same in every version of it. */
  readonly part: string;
  readonly heading: string;
  readonly text: string;
}

export interface CommentDocumentInfo {
  /** Its key among the plugin's documents; one line. */
  readonly id: string;
  /** What it is called on screen. */
  readonly title: string;
  /**
   * The folder or repository it belongs to, absolute: who may not read that folder gets nothing of the document. `null`,
   * or a folder of no vault that is open, closes it to every tool.
   */
  readonly folder: string | null;
}

export interface CommentDocument extends CommentDocumentInfo {
  readonly texts: readonly DocumentText[];
  /** All of them, the unsent ones too: Drey takes those out before a tool sees the document. */
  readonly threads: readonly DocumentThread[];
}

/** What a program says. */
export interface ProgramMessage {
  /** The name of the program's key, or of the assistant. */
  readonly author: string;
  readonly text: string;
  readonly by: 'program';
}

/** A thread a program begins. */
export interface ProgramComment extends ProgramMessage {
  readonly part: string;
  readonly heading: string;
  /** Exactly as it stands in the text of that part. */
  readonly quote: string;
}

/** Whether the plugin kept it; `reason` is for the log, a program is only told that the document did not take it. */
export type CommentKept = { readonly kept: true; readonly thread: string } | { readonly kept: false; readonly reason: string };

/**
 * A plugin's documents that take comments, and where their comments are kept. Each call has ten seconds; `signal` ends
 * when they are over or the caller gave up: from then on keep nothing any more, and settle. Until you do, no program can
 * write to that document again, or only after the plugin was loaded anew. An error, a late answer or one of another form goes into Drey's log, and no
 * word of it to a program.
 */
export interface CommentDocumentSource {
  /** The documents that take comments now. Only these are read, and only after their folder was judged. */
  list(signal: AbortSignal): Promise<readonly CommentDocumentInfo[]>;
  read(id: string, signal: AbortSignal): Promise<CommentDocument | null>;
  add(id: string, comment: ProgramComment, signal: AbortSignal): Promise<CommentKept>;
  reply(id: string, thread: string, message: ProgramMessage, signal: AbortSignal): Promise<CommentKept>;
  /** Asked only for a thread the same program began. */
  resolve(id: string, thread: string, resolved: boolean, by: Pick<ProgramMessage, 'author' | 'by'>, signal: AbortSignal): Promise<CommentKept>;
}
