import type { CommentDocument, CommentDocumentInfo, CommentDocumentSource, CommentKept, ProgramComment, ProgramMessage } from './types';
import { visibleDocument } from './visible';

/** A registered document as the comment tools hold it: without what the user has not sent, and with the three things a program may do. */
export interface OpenedDocument {
  /** What a tool calls it: `<plugin>://<id>`. */
  readonly name: string;
  readonly document: CommentDocument;
  add(comment: ProgramComment): Promise<CommentKept>;
  reply(thread: string, message: ProgramMessage): Promise<CommentKept>;
  resolve(thread: string, resolved: boolean, by: Pick<ProgramMessage, 'author' | 'by'>): Promise<CommentKept>;
}

/** The registered documents as the tools reach them. */
export interface CommentDocuments {
  /** The documents that take comments now, by name. */
  list(): Promise<readonly (CommentDocumentInfo & { readonly name: string })[]>;
  /** Null: nothing of this name takes comments now. */
  open(name: string): Promise<OpenedDocument | null>;
}

const NAME = /^([a-z0-9][a-z0-9._-]*):\/\/(.+)$/iu;

/** Whether a tool's `path` names a registered document: no path inside a vault has this form. */
export const isDocumentName = (path: unknown): path is string => typeof path === 'string' && NAME.test(path.trim());

/** Which documents of plugins take comments (ADR-0163): one source per plugin, asked anew at every call. */
export class CommentDocumentRegistry implements CommentDocuments {
  private readonly sources = new Map<string, CommentDocumentSource>();

  constructor(private readonly log: (message: string) => void = () => undefined) {}

  /** The source of `plugin`; a second one takes the place of the first. */
  register(plugin: string, source: CommentDocumentSource): () => void {
    this.sources.set(plugin, source);
    return () => {
      if (this.sources.get(plugin) === source) {
        this.sources.delete(plugin);
      }
    };
  }

  async list(): Promise<readonly (CommentDocumentInfo & { readonly name: string })[]> {
    const lists = [...this.sources].map(async ([plugin, source]) => {
      const infos = (await this.guarded(plugin, () => source.list())) ?? [];
      return infos.map((info) => ({ ...info, name: `${plugin}://${info.id}` })).filter(({ name }) => isDocumentName(name));
    });
    return (await Promise.all(lists)).flat();
  }

  async open(name: string): Promise<OpenedDocument | null> {
    const [, plugin = '', id = ''] = NAME.exec(name.trim()) ?? [];
    const source = this.sources.get(plugin);
    const read = source === undefined ? null : await this.guarded(plugin, () => source.read(id));
    if (source === undefined || read === null) {
      return null;
    }
    return {
      name: name.trim(),
      document: visibleDocument(read),
      add: (comment) => source.add(id, comment),
      reply: (thread, message) => source.reply(id, thread, message),
      resolve: (thread, resolved, by) => source.resolve(id, thread, resolved, by),
    };
  }

  /** A plugin that fails has no document; its words stay in the log, for they may quote one that is closed. */
  private async guarded<T>(plugin: string, ask: () => Promise<T>): Promise<T | null> {
    try {
      return await ask();
    } catch (error) {
      this.log(`the documents of "${plugin}" that take comments could not be read: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }
}
