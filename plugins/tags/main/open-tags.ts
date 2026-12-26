/**
 * The tags already in use, for a guide a model reads (ADR-0175). The index knows the tags of every folder, *Private* and
 * *Deny* ones included, so a tag is named only when a note bears it that every model may read: the folder lists judge
 * the notes by their names, and then the read point judges, where it really lies, one note of each tag. Folders with
 * text from others count as closed, or reading the guide would have to mark the conversation. So do chats and drafts:
 * a tag in a conversation is no tag of the notes.
 */
import type { MainPluginContext, NotesAccess, SectionSearchProvider } from '../../../shared/plugin-api';
import { DEFAULT_CHATS_DIR, isAutoSavePath } from '../../../shared/structural-folders';
import { decideAccess, foreignFolderOf, isClosed, neverReadBy } from '../../../shared/vault-tools';

/** Most tags the guide names. */
export const OPEN_TAGS_MAX = 60;
/** A longer tag is left out: it is a slip, or a sentence. */
const TAG_MAX_CHARS = 60;
/** Most notes judged at one reading; each asks the disk. */
const JUDGED_MAX = 400;
/** How long a reading waits for the first round of the index. */
const INDEX_WAIT_MS = 2_000;

export interface OpenTags {
  /** The most used first. */
  readonly tags: readonly string[];
  /** Some may be missing: there are more, or the index is not through. */
  readonly partial: boolean;
}

export type OpenTagsPorts = {
  readonly provider: () => SectionSearchProvider | null;
  readonly vault: Pick<MainPluginContext['vault'], 'listVaults' | 'access' | 'judgeRead'>;
  readonly indexWaitMs?: number;
};

interface NoteAt {
  readonly vaultId: string;
  readonly path: string;
}

export async function openTags(ports: OpenTagsPorts, vaultIds: readonly string[], signal: AbortSignal): Promise<OpenTags> {
  const provider = ports.provider();
  if (provider?.tagsByNote === undefined || vaultIds.length === 0) {
    return { tags: [], partial: false };
  }
  const ready = await indexed(provider, vaultIds, ports.indexWaitMs ?? INDEX_WAIT_MS);
  const notes = await openByName(ports, provider, vaultIds);
  const ranked = [...notes].sort(([a, x], [b, y]) => y.length - x.length || (a < b ? -1 : 1));
  const judge = new Judge(ports.vault);
  const tags: string[] = [];
  for (const [tag, bearers] of ranked) {
    if (tags.length === OPEN_TAGS_MAX || judge.exhausted || signal.aborted) {
      return { tags, partial: true };
    }
    if (await judge.anyOpen(bearers)) {
      tags.push(tag);
    }
  }
  return { tags, partial: !ready };
}

/** Whether the first round of these vaults is through, waited for a moment. */
async function indexed(provider: SectionSearchProvider, vaultIds: readonly string[], waitMs: number): Promise<boolean> {
  if (provider.whenIndexed === undefined) {
    return true;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), waitMs)));
  const through = provider.whenIndexed({ kind: 'vaults', vaultIds: [...vaultIds] }).then((failed) => failed.length === 0, () => false);
  try {
    return await Promise.race([through, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The notes of each tag that no list closes by their name. */
async function openByName({ vault }: OpenTagsPorts, provider: SectionSearchProvider, vaultIds: readonly string[]): Promise<Map<string, NoteAt[]>> {
  const access = await vault.access(false);
  const found = new Map<string, NoteAt[]>();
  for (const { id, chatsDir } of (await vault.listVaults()).filter(({ id }) => vaultIds.includes(id))) {
    for (const [path, tags] of provider.tagsByNote?.(id) ?? []) {
      if (isAutoSavePath(path, chatsDir ?? DEFAULT_CHATS_DIR) || isShut(access, id, path)) {
        continue;
      }
      for (const tag of tags.filter(({ length }) => length <= TAG_MAX_CHARS)) {
        const bearers = found.get(tag);
        if (bearers === undefined) {
          found.set(tag, [{ vaultId: id, path }]);
        } else {
          bearers.push({ vaultId: id, path });
        }
      }
    }
  }
  return found;
}

const isShut = (access: NotesAccess | undefined, vaultId: string, path: string): boolean =>
  isClosed(decideAccess(access, vaultId, path)) || neverReadBy(access, vaultId, path) || foreignFolderOf(access, vaultId, path) !== null;

/** The read point's word on single notes, each asked once. */
class Judge {
  private readonly verdicts = new Map<string, boolean>();

  constructor(private readonly vault: Pick<MainPluginContext['vault'], 'judgeRead'>) {}

  get exhausted(): boolean {
    return this.verdicts.size >= JUDGED_MAX;
  }

  async anyOpen(notes: readonly NoteAt[]): Promise<boolean> {
    for (const note of notes) {
      if (this.exhausted) {
        return false;
      }
      if (await this.isOpen(note)) {
        return true;
      }
    }
    return false;
  }

  private async isOpen({ vaultId, path }: NoteAt): Promise<boolean> {
    const key = `${vaultId}:${path}`;
    const known = this.verdicts.get(key);
    if (known !== undefined) {
      return known;
    }
    const verdict = await this.vault.judgeRead(path, { vaultId, mayReadPrivate: false });
    const open = verdict.closed === null && !verdict.private && verdict.foreign === undefined;
    this.verdicts.set(key, open);
    return open;
  }
}
