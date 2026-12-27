/**
 * The comment tools over a document a plugin registered (ADR-0163). The document arrives without what the user has not
 * sent. The folder it belongs to is judged by the read point of every other tool; one that is closed answers like one
 * that does not exist. A program closes only what it began itself: the user closes his own.
 */
import { placeOfPassage, type CommentDocuments, type DocumentMessage, type DocumentText, type DocumentThread, type OpenedDocument, type Written } from '../comment-documents';
import { relativeInside } from '../../packages/workspace/src/pia-places';
import { lineAt, lineStarts, sameAuthor } from '../review';
import { askedToComment, type CommentCall } from './comments';
import { findQuote, oneLine } from './quote';
import { fail, ok, plural, refuse, type McpToolResult } from './types';

type Args = Record<string, unknown>;

/** Where the folder of a document stands for the read point: a name in a vault. */
interface Place {
  readonly vault: string;
  readonly probe: string;
}

const textArg = (args: Args, key: string): string => (typeof args[key] === 'string' ? args[key].trim() : '');

const unknown = (name: string): string =>
  `Error: no document "${oneLine(name, 80)}" takes comments from you. vault_comments without a path lists those that do.`;

/** Every open vault the folder lies in; none: it cannot be told whose document it is, and it stays closed. */
function placesOf(call: CommentCall, folder: string | null): Place[] {
  const reachable = new Set(call.scope.inScope.map(({ id }) => id));
  return call.scope.vaults().flatMap((vault) => {
    const inside = folder === null || folder === '' || !reachable.has(vault.id) ? null : relativeInside(vault.path, folder);
    // A name in the folder: the rules are the folder's, and nothing has to stand there.
    return inside === null ? [] : [{ vault: vault.id, probe: inside === '' ? 'document' : `${inside}/document` }];
  });
}

/** Whether the read point lets the caller into the folder a document belongs to. */
async function mayRead(call: CommentCall, folder: string | null): Promise<boolean> {
  const places = placesOf(call, folder);
  for (const { vault, probe } of places) {
    if ((await call.scope.readRefusal(vault, probe, false)) !== null) {
      return false;
    }
  }
  return places.length > 0;
}

/** Something of the document reaches the caller: a *Private* folder binds its conversation, as with a note. */
async function noteRead(call: CommentCall, { document }: OpenedDocument): Promise<void> {
  for (const { vault, probe } of placesOf(call, document.folder)) {
    await call.scope.noteRead(vault, probe);
  }
}

/** `vault_comments` without a path: the registered documents with an open comment the caller may see. */
export async function listDocuments(call: CommentCall, documents: CommentDocuments): Promise<McpToolResult> {
  const lines: string[] = [];
  for (const opened of await documents.openAll((folder) => mayRead(call, folder), call.signal)) {
    const open = opened.document.threads.filter((thread) => !thread.resolved).length;
    if (open > 0) {
      // Only what is named in the answer was read by the conversation.
      await noteRead(call, opened);
      lines.push(`${opened.name}: ${oneLine(opened.document.title)} (${plural(open, 'open thread')})`);
    }
  }
  const notes = 'For the comments on a note, pass its path.';
  return ok(lines.length === 0 ? `No document besides the notes has open comments. ${notes}` : `Documents with open comments:\n\n${lines.join('\n')}\n\nPass one of these names as \`path\`. ${notes}`);
}

/** The document `name` when the caller may read it. */
async function openDocument(call: CommentCall, documents: CommentDocuments, name: string): Promise<OpenedDocument | null> {
  const opened = await documents.open(name, (folder) => mayRead(call, folder), call.signal);
  if (opened !== null) {
    await noteRead(call, opened);
  }
  return opened;
}

const WRITERS: Readonly<Record<DocumentMessage['by'], string>> = { owner: 'the user', program: 'a program', plugin: 'Drey' };

const messageLine = (message: DocumentMessage): string =>
  `  ${message.author || 'unknown'} (${WRITERS[message.by]}, ${message.at}): ${message.text.replace(/\n/g, '\n    ')}`;

/** Where a thread points in the document as it is now. */
function placeOf(thread: DocumentThread, texts: readonly DocumentText[]): string {
  if (thread.part === '') {
    return 'whole document';
  }
  const text = texts.find(({ part }) => part === thread.part);
  const under = `under "${oneLine(text?.heading ?? thread.heading, 80)}"`;
  if (text !== undefined && thread.quote === '') {
    return under;
  }
  const at = text === undefined ? undefined : placeOfPassage(text.text, thread).from;
  return at === undefined ? `detached, it was ${under}` : `${under}, line ${lineAt(lineStarts(text!.text), at)}`;
}

function threadBlock(thread: DocumentThread, texts: readonly DocumentText[]): string {
  const head = `[thread ${thread.id}] ${thread.resolved ? 'resolved' : 'open'} · ${placeOf(thread, texts)}`;
  return [thread.quote === '' ? head : `${head}: "${oneLine(thread.quote)}"`, ...thread.messages.map(messageLine)].join('\n');
}

/** The four tools over one registered document. */
export class DocumentComments {
  constructor(
    private readonly call: CommentCall,
    private readonly documents: CommentDocuments,
  ) {}

  async read(args: Args): Promise<McpToolResult> {
    const opened = await this.open(args);
    if ('content' in opened) {
      return opened;
    }
    const { title, texts, threads } = opened.document;
    const withResolved = args['resolved'] === true;
    const shown = threads.filter((thread) => withResolved || !thread.resolved);
    const hidden = threads.length - shown.length;
    const tail = hidden > 0 ? ` (${plural(hidden, 'resolved thread')} not shown, pass resolved=true to see them)` : '';
    const name = `${opened.name}, ${oneLine(title)}`;
    const said =
      shown.length === 0
        ? `${name}, has no ${withResolved ? '' : 'open '}comments${tail}.`
        : `Comments on ${name}: ${plural(shown.length, 'thread')}${tail}\n\n${shown.map((thread) => threadBlock(thread, texts)).join('\n\n')}`;
    const whole = args['content'] === true ? texts.map(({ heading, text }) => `--- ${oneLine(heading)} ---\n${text}`) : [];
    return ok([said, ...(whole.length > 0 ? ['The document as it is now:', ...whole] : [])].join('\n\n'));
  }

  async add(args: Args): Promise<McpToolResult> {
    const [quote, text] = [textArg(args, 'quote'), textArg(args, 'text')];
    if (quote === '' || text === '') {
      return fail(quote === '' ? 'Error: `quote` is empty: give the passage the comment is about.' : 'Error: `text` is empty: write the comment.');
    }
    return this.change('vault_comment_add', args, ({ document }) => {
      const at = quoted(document.texts, quote);
      return typeof at === 'string'
        ? fail(`Error: the quote "${oneLine(quote, 80)}" ${at}.`)
        : (opened) => this.kept(opened.add({ ...at, author: this.call.author, text, by: 'program' }), (id) => `Opened thread ${id} on ${opened.name}, under "${oneLine(at.heading, 80)}", as ${this.call.author}.`);
    });
  }

  async reply(args: Args): Promise<McpToolResult> {
    const text = textArg(args, 'text');
    if (text === '') {
      return fail('Error: `text` is empty: write the reply.');
    }
    return this.changeThread('vault_comment_reply', args, (thread) => (opened) =>
      this.kept(opened.reply(thread.id, { author: this.call.author, text, by: 'program' }), () => `Replied in thread ${thread.id} on ${opened.name} as ${this.call.author}.`),
    );
  }

  async resolve(args: Args): Promise<McpToolResult> {
    const reopen = args['reopen'] === true;
    return this.changeThread('vault_comment_resolve', args, (thread) => {
      const [first] = thread.messages;
      if (first?.by !== 'program' || !sameAuthor(first.author, this.call.author)) {
        return fail(`Error: thread ${thread.id} was begun by ${first?.author || 'someone else'}, so it is not yours to ${reopen ? 'open again' : 'resolve'}. Answer in it with vault_comment_reply.`);
      }
      return (opened) =>
        this.kept(opened.resolve(thread.id, !reopen, { author: this.call.author, by: 'program' }), () => `Thread ${thread.id} on ${opened.name} is ${reopen ? 'open again' : 'resolved'}.`);
    });
  }

  private changeThread(tool: string, args: Args, change: (thread: DocumentThread) => McpToolResult | Write): Promise<McpToolResult> {
    const id = textArg(args, 'thread');
    return this.change(tool, args, ({ name, document }) => {
      const thread = document.threads.find((one) => one.id === id || one.messages.some((message) => message.id === id));
      return thread === undefined ? fail(`Error: ${name} has no comment thread "${oneLine(id, 80)}". List them with vault_comments.`) : change(thread);
    });
  }

  /**
   * One change: worked out on the document as read, so a refusal comes before the user is asked, and again on the one
   * that stands after his answer.
   */
  private async change(tool: string, args: Args, make: (opened: OpenedDocument) => McpToolResult | Write): Promise<McpToolResult> {
    const before = await this.open(args);
    if ('content' in before) {
      return before;
    }
    const tried = make(before);
    if (typeof tried !== 'function') {
      return tried;
    }
    const declined = await this.askedRefusal(before, tool, args);
    if (declined !== null) {
      return declined;
    }
    const now = await this.open(args);
    if ('content' in now) {
      return now;
    }
    const write = make(now);
    return typeof write === 'function' ? await write(now) : write;
  }

  /** The rule of a note's comments: asked once the conversation read *Private* or text from others. */
  private async askedRefusal(opened: OpenedDocument, tool: string, args: Args): Promise<McpToolResult | null> {
    let privateRead = false;
    for (const { vault, probe } of placesOf(this.call, opened.document.folder)) {
      privateRead ||= await this.call.scope.writeAsks(vault, probe);
    }
    return askedToComment(this.call, { tool, args: { ...args, document: opened.document.title }, privateRead });
  }

  private async open(args: Args): Promise<OpenedDocument | McpToolResult> {
    const name = String(args['path']);
    return (await openDocument(this.call, this.documents, name)) ?? refuse(unknown(name));
  }

  /** What a plugin says of its own accord may quote what the user has not sent: a program gets a sentence of Drey's. */
  private async kept(answer: Promise<Written>, said: (thread: string) => string): Promise<McpToolResult> {
    const written = await answer;
    return written.kept ? ok(said(written.thread)) : fail(NOT_KEPT[written.why]);
  }
}

const NOT_KEPT: Readonly<Record<'refused' | 'unknown' | 'busy', string>> = {
  refused: 'Error: the document did not take this. It may have changed or be closed: read it again with vault_comments.',
  unknown: 'Error: the document gave no valid answer, so this may or may not have been kept. Look with vault_comments before you try again.',
  busy: 'Error: an earlier comment on this document is still being kept, so this one was not sent. Look with vault_comments later. If this stays, the plugin has to be loaded again.',
};

type Write = (opened: OpenedDocument) => Promise<McpToolResult>;

/** The one place `quote` stands at in the texts, else why not. */
function quoted(texts: readonly DocumentText[], quote: string): Pick<DocumentThread, 'part' | 'heading' | 'quote'> | string {
  const hits = texts.map(({ part, heading, text }) => ({ part, heading, text, at: findQuote(text, quote) }));
  const more = hits.find(({ at }) => typeof at === 'string' && at.startsWith('stands'));
  const found = hits.flatMap(({ part, heading, text, at }) => (typeof at === 'string' ? [] : [{ part, heading, quote: text.slice(at.from, at.to) }]));
  if (more !== undefined || found.length > 1) {
    return 'stands more than once in the document: quote more of it so it names one place';
  }
  return found[0] ?? 'is not in the document: copy the passage exactly as vault_comments shows it with content=true';
}
