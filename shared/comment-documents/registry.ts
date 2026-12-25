import { checkedDocument, checkedInfos, checkedKept } from './checked';
import { PluginGuard } from './guard';
import type { CommentDocument, CommentDocumentInfo, CommentDocumentSource, ProgramComment, ProgramMessage } from './types';
import { visibleDocument } from './visible';

/** How a write ended. `refused`: the plugin did not take it. `unknown`: it failed or gave no answer in time, so it may have kept it. */
export type Written = { readonly kept: true; readonly thread: string } | { readonly kept: false; readonly why: 'refused' | 'unknown' };

/** A registered document as the comment tools hold it: without what the user has not sent, and with the three things a program may do. */
export interface OpenedDocument {
  /** What a tool calls it: `<plugin>://<id>`. */
  readonly name: string;
  readonly document: CommentDocument;
  add(comment: ProgramComment): Promise<Written>;
  reply(thread: string, message: ProgramMessage): Promise<Written>;
  resolve(thread: string, resolved: boolean, by: Pick<ProgramMessage, 'author' | 'by'>): Promise<Written>;
}

/** Whether the caller may read what belongs to this folder. */
export type FolderJudge = (folder: string | null) => Promise<boolean>;

/** The registered documents as the tools reach them. A plugin is asked for a document only once its folder was judged. */
export interface CommentDocuments {
  /** The documents the caller may read. */
  openAll(mayRead: FolderJudge, signal?: AbortSignal): Promise<readonly OpenedDocument[]>;
  /** Null: nothing of this name takes comments of the caller now. */
  open(name: string, mayRead: FolderJudge, signal?: AbortSignal): Promise<OpenedDocument | null>;
}

interface Registered {
  readonly plugin: string;
  readonly source: CommentDocumentSource;
}

const NAME = /^([a-z0-9][a-z0-9._-]*):\/\/(.+)$/iu;

/** Whether a tool's `path` names a registered document: no path inside a vault has this form. */
export const isDocumentName = (path: unknown): path is string => typeof path === 'string' && NAME.test(path.trim());

/** Which documents of plugins take comments (ADR-0163): one source per plugin, asked anew at every call and always through the guard. */
export class CommentDocumentRegistry implements CommentDocuments {
  private readonly sources = new Map<string, CommentDocumentSource>();
  private readonly guard: PluginGuard;

  constructor(log: (message: string) => void = () => undefined, limitMs?: number) {
    this.guard = new PluginGuard(log, limitMs);
  }

  /** The source of `plugin`; a second one takes the place of the first. */
  register(plugin: string, source: CommentDocumentSource): () => void {
    this.sources.set(plugin, source);
    return () => {
      if (this.sources.get(plugin) === source) {
        this.sources.delete(plugin);
      }
    };
  }

  async openAll(mayRead: FolderJudge, signal?: AbortSignal): Promise<readonly OpenedDocument[]> {
    const lists = [...this.sources].map(async ([plugin, source]) => {
      const from = { plugin, source };
      const infos = await this.infos(from, signal);
      return Promise.all(infos.map((info) => this.read(from, info, mayRead, signal)));
    });
    return (await Promise.all(lists)).flat().flatMap((opened) => opened ?? []);
  }

  async open(name: string, mayRead: FolderJudge, signal?: AbortSignal): Promise<OpenedDocument | null> {
    const [, plugin = '', id = ''] = NAME.exec(name.trim()) ?? [];
    const source = this.sources.get(plugin);
    if (source === undefined) {
      return null;
    }
    const from = { plugin, source };
    const info = (await this.infos(from, signal)).find((one) => one.id === id);
    return info === undefined ? null : this.read(from, info, mayRead, signal);
  }

  private async infos({ plugin, source }: Registered, signal?: AbortSignal): Promise<readonly CommentDocumentInfo[]> {
    const what = 'list';
    const check = (answer: unknown): readonly CommentDocumentInfo[] => checkedInfos(answer, (error) => this.guard.note(plugin, what, error));
    return (await this.guard.ask(plugin, { what, ask: (own) => source.list(own), check }, signal))?.answer ?? [];
  }

  /** The folder is judged before the plugin is asked, so a closed document takes no longer than an unknown one, and again as the document names it. */
  private async read({ plugin, source }: Registered, { id, folder }: CommentDocumentInfo, mayRead: FolderJudge, signal?: AbortSignal): Promise<OpenedDocument | null> {
    if (!(await mayRead(folder))) {
      return null;
    }
    const read = (await this.guard.ask(plugin, { what: `read ${id}`, ask: (own) => source.read(id, own), check: checkedDocument }, signal))?.answer ?? null;
    if (read === null || (read.folder !== folder && !(await mayRead(read.folder)))) {
      return null;
    }
    const write = (what: string, ask: (own: AbortSignal) => unknown): Promise<Written> => this.write(plugin, `${what} ${id}`, ask, signal);
    return {
      name: `${plugin}://${id}`,
      document: visibleDocument(read),
      add: (comment) => write('add', (own) => source.add(id, comment, own)),
      reply: (thread, message) => write('reply', (own) => source.reply(id, thread, message, own)),
      resolve: (thread, resolved, by) => write('resolve', (own) => source.resolve(id, thread, resolved, by, own)),
    };
  }

  private async write(plugin: string, what: string, ask: (own: AbortSignal) => unknown, signal?: AbortSignal): Promise<Written> {
    const asked = await this.guard.ask(plugin, { what, ask, check: checkedKept }, signal);
    if (asked === null) {
      return { kept: false, why: 'unknown' };
    }
    if (!asked.answer.kept) {
      this.guard.note(plugin, what, asked.answer.reason);
      return { kept: false, why: 'refused' };
    }
    return asked.answer;
  }
}
