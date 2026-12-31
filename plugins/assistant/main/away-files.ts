/**
 * The files of a chat a page outside Drey may open (ADR-0215): what an answer written at the desk shows or names, and the
 * PDFs that came from such a page. The page names an id, never a path. A path an answer to the page holds counts only
 * where a desk answer named the same file: whoever has the phone could make Pia write any path.
 */
import { createHash } from 'node:crypto';
import { resolveAssetRef } from '../../../shared/asset-refs';
import { IMAGE_DATA_TOTAL_BYTES } from '../../../shared/conversation';
import { externalDocumentExtension } from '../../../shared/external-document';
import { isPdfPath } from '../../../shared/pdf-text';
import { isPicturePath } from '../../../shared/pictures';
import type { OwnerChatFile, OwnerChatFileRef } from '../../../shared/plugin-api';
import type { ChatNoteTurn } from '../shared/chat-note.js';
import { fileMime } from './file-mime';
import { refsIn, type FileRef } from './file-refs';
import type { ReadJudge } from './replay-access';

export interface AwayFilePorts {
  /** The vaults of the workspace in front, the one of the chats first. */
  readonly vaults: () => Promise<readonly string[]>;
  readonly judge: ReadJudge;
  /** Where the file really lies; rejects for one with a second name on the disk. */
  readonly landing: (path: string, vaultId: string) => Promise<string>;
  /** Every file of the vault. */
  readonly list: (vaultId: string) => Promise<readonly string[]>;
  /** Null: it has more bytes than `max`. */
  readonly load: (path: string, vaultId: string, max: number) => Promise<Uint8Array | null>;
}

interface FoundFile {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly vaultId: string;
}

interface TurnFile extends FoundFile {
  readonly kind: OwnerChatFileRef['kind'];
  readonly refs: readonly string[];
}

const NOT_THERE = null;
const isDocument = (path: string): boolean => isPdfPath(path) || externalDocumentExtension(path) !== null;
const isOpened = (path: string): boolean => isDocument(path) || isPicturePath(path);
const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export class AwayFiles {
  /** The files of each vault for a name without a folder, until something changes in a vault. */
  private readonly lists = new Map<string, Promise<readonly string[]>>();

  constructor(private readonly ports: AwayFilePorts) {}

  changed(): void {
    this.lists.clear();
  }

  /** The files of each turn, in its order. */
  async of(chat: string, turns: readonly ChatNoteTurn[]): Promise<readonly (readonly OwnerChatFileRef[])[]> {
    return (await this.all(chat, turns)).map((files) => files.map(({ id, name, kind, refs }) => ({ id, name, kind, refs })));
  }

  async open(chat: string, turns: readonly ChatNoteTurn[], id: string): Promise<OwnerChatFile | null> {
    const file = (await this.all(chat, turns)).flat().find((one) => one.id === id);
    if (file === undefined) {
      return null;
    }
    const bytes = await this.ports.load(file.path, file.vaultId, IMAGE_DATA_TOTAL_BYTES);
    return bytes === null ? { kind: 'large' } : { kind: 'file', name: file.name, mime: fileMime(file.path), data: Buffer.from(bytes).toString('base64') };
  }

  private async all(chat: string, turns: readonly ChatNoteTurn[]): Promise<readonly (readonly TurnFile[])[]> {
    const vaults = await this.ports.vaults();
    const found = new Map<string, Promise<FoundFile | null>>();
    const find = (ref: string, vaultId?: string): Promise<FoundFile | null> => {
      const key = JSON.stringify([ref, vaultId]);
      const answer = found.get(key) ?? this.find(chat, ref, vaultId === undefined ? vaults : vaults.filter((one) => one === vaultId)).catch(() => NOT_THERE);
      found.set(key, answer);
      return answer;
    };
    const files = await Promise.all(turns.map(async (turn) => together(await Promise.all(refsOf(turn).map(async (ref) => ({ ref, file: await find(ref.ref, ref.vaultId) }))))));
    const known = new Set(files.flatMap((list, at) => (turns[at]!.meta.away === true && turns[at]!.role === 'assistant' ? [] : list.map(({ id }) => id))));
    return files.map((list) => list.filter(({ id }) => known.has(id)));
  }

  private async find(chat: string, ref: string, vaults: readonly string[]): Promise<FoundFile | null> {
    const labelled = vaults.find((id) => ref.startsWith(`${id}:`));
    const [name, places] = labelled === undefined ? [ref, vaults] : [ref.slice(labelled.length + 1), [labelled]];
    const resolved = resolveAssetRef(chat, name);
    const candidates = resolved.kind === 'vault' ? resolved.candidates.filter(isOpened) : [];
    for (const vaultId of places) {
      for (const path of candidates) {
        const file = await this.allowed(path, vaultId);
        if (file !== null) {
          return file;
        }
      }
    }
    return candidates.length === 0 || name.includes('/') ? null : this.byName(candidates.map(nameOf), places);
  }

  /** A name without its folder means the file of that name, as a wikilink does. */
  private async byName(names: readonly string[], vaults: readonly string[]): Promise<FoundFile | null> {
    const wanted = new Set(names.map((name) => name.toLowerCase()));
    for (const vaultId of vaults) {
      const list = this.lists.get(vaultId) ?? this.ports.list(vaultId);
      this.lists.set(vaultId, list);
      for (const path of (await list).filter((one) => wanted.has(nameOf(one).toLowerCase()))) {
        const file = await this.allowed(path, vaultId);
        if (file !== null) {
          return file;
        }
      }
    }
    return null;
  }

  /** Judged by its name and by where it really lies. The phone is his own device: *Private* is open to it, as in its notes (ADR-0141). */
  private async allowed(path: string, vaultId: string): Promise<FoundFile | null> {
    if ((await this.ports.judge(path, { vaultId, mayReadPrivate: true })).closed !== null) {
      return null;
    }
    const real = await this.ports.landing(path, vaultId).catch(() => null);
    if (real === null || !isOpened(real)) {
      return null;
    }
    return { id: createHash('sha256').update(`${vaultId}\n${real}`).digest('hex').slice(0, 32), name: nameOf(path), path: real, vaultId };
  }
}

/** What of the turn may be a file: the PDFs he sent from a page, what her answer names, and what she made for it. */
function refsOf(turn: ChatNoteTurn): readonly (FileRef & { readonly vaultId?: string })[] {
  if (turn.role === 'user') {
    return turn.meta.away !== true ? [] : turn.attachments.filter(({ path }) => isPdfPath(path)).map(({ path, vaultId }) => ({ ref: path, ...(vaultId === undefined ? {} : { vaultId }) }));
  }
  if (turn.meta.news !== undefined) {
    return [];
  }
  const made = turn.tool.flatMap((entry) => (entry.kind === 'written' && entry.created === true && isOpened(entry.path) ? [{ ref: entry.path, ...(entry.vault === undefined ? {} : { vaultId: entry.vault }) }] : []));
  return [...refsIn(turn.text, { document: isDocument, picture: isPicturePath }), ...made];
}

/** One entry for each file of the turn; one that stands as a picture and as a link is both. */
function together(refs: readonly { readonly ref: FileRef; readonly file: FoundFile | null }[]): readonly TurnFile[] {
  const files = new Map<string, TurnFile>();
  for (const { ref, file } of refs) {
    if (file !== null) {
      const kind = ref.shown === true && isPicturePath(file.path) ? 'picture' : 'file';
      const key = `${kind} ${file.id}`;
      const written = ref.written === undefined ? [] : [ref.written];
      files.set(key, { ...file, kind, refs: [...new Set([...(files.get(key)?.refs ?? []), ...written])] });
    }
  }
  return [...files.values()].filter(({ id, kind, refs }) => kind === 'picture' || refs.length > 0 || !files.has(`picture ${id}`));
}
