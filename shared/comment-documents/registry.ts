import { checkedDocument, checkedInfos, checkedKept } from './checked';
import { PluginGuard } from './guard';
import type { CommentDocument, CommentDocumentInfo, CommentDocumentSource, ProgramComment, ProgramMessage } from './types';
import { visibleDocument } from './visible';

/**
 * How a write ended. `refused`: the plugin did not take it. `unknown`: it failed or gave no answer in time, so it may
 * have kept it. `busy`: it was not asked, for it still keeps an earlier one whose time is over.
 */
export type Written = { readonly kept: true; readonly thread: string } | { readonly kept: false; readonly why: 'refused' | 'unknown' | 'busy' };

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
  /** The writes, with their document, that ended for the caller and not yet for the plugin. A document is free again when they settle, or with the next registration. */
  readonly late: Map<Promise<void>, string>;
}

interface Write {
  readonly id: string;
  readonly what: string;
  readonly ask: (own: AbortSignal) => unknown;
}

const NAME = /^([a-z0-9][a-z0-9._-]*):\/\/(.+)$/iu;

/** Whether a tool's `path` names a registered document: no path inside a vault has this form. */
export const isDocumentName = (path: unknown): path is string => typeof path === 'string' && NAME.test(path.trim());

/** Which documents of plugins take comments (ADR-0163): one source per plugin, asked anew at every call and always through the guard. */
export class CommentDocumentRegistry implements CommentDocuments {
  private readonly sources = new Map<string, Registered>();
  private readonly guard: PluginGuard;

  constructor(log: (message: string) => void = () => undefined, limitMs?: number) {
    this.guard = new PluginGuard(log, limitMs);
  }

  /** The source of `plugin`; a second one takes the place of the first. */
  register(plugin: string, source: CommentDocumentSource): () => void {
    const own: Registered = { plugin, source, late: new Map() };
    this.sources.set(plugin, own);
    return () => {
      if (this.sources.get(plugin) === own) {
        this.sources.delete(plugin);
      }
    };
  }

  async openAll(mayRead: FolderJudge, signal?: AbortSignal): Promise<readonly OpenedDocument[]> {
    const lists = [...this.sources.values()].map(async (from) => {
      const infos = await this.infos(from, signal);
      return Promise.all(infos.map((info) => this.read(from, info, mayRead, signal)));
    });
    return (await Promise.all(lists)).flat().flatMap((opened) => opened ?? []);
  }

  async open(name: string, mayRead: FolderJudge, signal?: AbortSignal): Promise<OpenedDocument | null> {
    const [, plugin = '', id = ''] = NAME.exec(name.trim()) ?? [];
    const from = this.sources.get(plugin);
    if (from === undefined) {
      return null;
    }
    const info = (await this.infos(from, signal)).find((one) => one.id === id);
    return info === undefined ? null : this.read(from, info, mayRead, signal);
  }

  private async infos({ plugin, source }: Registered, signal?: AbortSignal): Promise<readonly CommentDocumentInfo[]> {
    const what = 'list';
    const check = (answer: unknown): readonly CommentDocumentInfo[] => checkedInfos(answer, (error) => this.guard.note(plugin, what, error));
    return (await this.guard.ask(plugin, { what, ask: (own) => source.list(own), check }, signal))?.answer ?? [];
  }

  /** The folder is judged before the plugin is asked, so a closed document takes no longer than an unknown one, and again as the document names it. */
  private async read(from: Registered, { id, folder }: CommentDocumentInfo, mayRead: FolderJudge, signal?: AbortSignal): Promise<OpenedDocument | null> {
    if (!(await mayRead(folder))) {
      return null;
    }
    const { plugin, source } = from;
    const read = (await this.guard.ask(plugin, { what: `read ${id}`, ask: (own) => source.read(id, own), check: checkedDocument }, signal))?.answer ?? null;
    if (read === null || (read.folder !== folder && !(await mayRead(read.folder)))) {
      return null;
    }
    const write = (what: string, ask: (own: AbortSignal) => unknown): Promise<Written> => this.write(from, { id, what: `${what} ${id}`, ask }, signal);
    return {
      name: `${plugin}://${id}`,
      document: visibleDocument(read),
      add: (comment) => write('add', (own) => source.add(id, comment, own)),
      reply: (thread, message) => write('reply', (own) => source.reply(id, thread, message, own)),
      resolve: (thread, resolved, by) => write('resolve', (own) => source.resolve(id, thread, resolved, by, own)),
    };
  }

  private async write({ plugin, late }: Registered, { id, what, ask }: Write, signal?: AbortSignal): Promise<Written> {
    if ([...late.values()].includes(id)) {
      // Whoever looks now does not find the earlier one yet, and would write it twice.
      return { kept: false, why: 'busy' };
    }
    const onLate = (settled: Promise<void>): void => {
      late.set(settled, id);
      void settled.then(() => late.delete(settled));
    };
    const asked = await this.guard.ask(plugin, { what, ask, check: checkedKept, onLate }, signal);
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
