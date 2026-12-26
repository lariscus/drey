/**
 * The tags already in use, for a guide a model reads (ADR-0175). The index knows the tags of every folder, *Private* and
 * *Deny* ones included, so a tag is named only when a note bears it that every model may read: the folder lists judge
 * the notes by their names, and then the read point judges, where it really lies, one note of each tag. Folders with
 * text from others count as closed, or reading the guide would have to mark the conversation. So do chats and drafts:
 * a tag in a conversation is no tag of the notes. A prefix the user colored is a tag too, so it is named by the same rule.
 */
import type { MainPluginContext, NotesAccess, SectionSearchProvider } from '../../../shared/plugin-api';
import { DEFAULT_CHATS_DIR, isAutoSavePath } from '../../../shared/structural-folders';
import { matchesPrefix } from '../../../shared/tag-style';
import { decideAccess, foreignFolderOf, isClosed, neverReadBy, raceSignal } from '../../../shared/vault-tools';

/** Most tags the guide names. */
export const OPEN_TAGS_MAX = 60;
/** A longer tag is left out: it is a slip, or a sentence. */
const TAG_MAX_CHARS = 60;
/** Most notes judged at one reading; each asks the disk. */
const JUDGED_MAX = 400;
/** How long a reading waits for the first round of the index. */
const INDEX_WAIT_MS = 2_000;
/** How long a reading looks for tags in all; under the limit of a guide (`GUIDE_LIMIT_MS`), so that the rest of it always arrives. */
const BUDGET_MS = 3_000;

export interface OpenTags {
  /** The most used first. */
  readonly tags: readonly string[];
  /** Some may be missing: there are more, the index is not through, or the time ran out. */
  readonly partial: boolean;
  /** Those of the prefixes asked about that such a note bears, itself or below it. One that was not judged in time is missing. */
  readonly prefixes: ReadonlySet<string>;
}

export interface TagsAsked {
  readonly vaultIds: readonly string[];
  readonly prefixes: readonly string[];
}

export type OpenTagsPorts = {
  readonly provider: () => SectionSearchProvider | null;
  readonly vault: Pick<MainPluginContext['vault'], 'listVaults' | 'access' | 'judgeRead'>;
  readonly indexWaitMs?: number;
  readonly budgetMs?: number;
};

interface NoteAt {
  readonly vaultId: string;
  readonly path: string;
}

export async function openTags(ports: OpenTagsPorts, asked: TagsAsked, signal: AbortSignal): Promise<OpenTags> {
  const provider = ports.provider();
  if (provider?.tagsByNote === undefined || asked.vaultIds.length === 0) {
    return { tags: [], partial: false, prefixes: new Set() };
  }
  const budget = new AbortController();
  const timer = setTimeout(() => budget.abort(), ports.budgetMs ?? BUDGET_MS);
  const ends = AbortSignal.any([signal, budget.signal]);
  const found = { tags: [] as string[], prefixes: new Set<string>() };
  try {
    const whole = await raceSignal(collect(ports, provider, asked, { found, ends }), ends);
    return { ...found, partial: !whole };
  } catch (error) {
    if (!budget.signal.aborted) {
      throw error;
    }
    return { tags: [...found.tags], prefixes: new Set(found.prefixes), partial: true };
  } finally {
    clearTimeout(timer);
  }
}

/** Fills `found`, the prefixes first; whether nothing can be missing. */
async function collect(
  ports: OpenTagsPorts,
  provider: SectionSearchProvider,
  { vaultIds, prefixes }: TagsAsked,
  { found, ends }: { readonly found: { readonly tags: string[]; readonly prefixes: Set<string> }; readonly ends: AbortSignal },
): Promise<boolean> {
  const ready = await indexed(provider, vaultIds, ports.indexWaitMs ?? INDEX_WAIT_MS);
  const { notes, whole } = await openByName(ports, provider, vaultIds);
  const judge = new Judge(ports.vault, ends);
  for (const prefix of prefixes) {
    if (await judge.anyOpen([...notes].flatMap(([tag, bearers]) => (matchesPrefix(tag, prefix) ? bearers : [])))) {
      found.prefixes.add(prefix);
    }
  }
  const ranked = [...notes].filter(([tag]) => tag.length <= TAG_MAX_CHARS).sort(([a, x], [b, y]) => y.length - x.length || (a < b ? -1 : 1));
  for (const [tag, bearers] of ranked) {
    if (found.tags.length === OPEN_TAGS_MAX || judge.exhausted) {
      return false;
    }
    if (await judge.anyOpen(bearers)) {
      found.tags.push(tag);
    }
  }
  return ready && whole && !judge.exhausted;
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

/** The notes of each tag that no list closes by their name; not `whole` when a vault asked for is not listed, as after a switch of the workspace. */
async function openByName({ vault }: OpenTagsPorts, provider: SectionSearchProvider, vaultIds: readonly string[]): Promise<{ readonly notes: ReadonlyMap<string, NoteAt[]>; readonly whole: boolean }> {
  const access = await vault.access(false);
  const found = new Map<string, NoteAt[]>();
  const listed = (await vault.listVaults()).filter(({ id }) => vaultIds.includes(id));
  for (const { id, chatsDir } of listed) {
    for (const [path, tags] of provider.tagsByNote?.(id) ?? []) {
      if (isAutoSavePath(path, chatsDir ?? DEFAULT_CHATS_DIR) || isShut(access, id, path)) {
        continue;
      }
      for (const tag of tags) {
        const bearers = found.get(tag);
        if (bearers === undefined) {
          found.set(tag, [{ vaultId: id, path }]);
        } else {
          bearers.push({ vaultId: id, path });
        }
      }
    }
  }
  return { notes: found, whole: vaultIds.every((id) => listed.some((entry) => entry.id === id)) };
}

const isShut = (access: NotesAccess | undefined, vaultId: string, path: string): boolean =>
  isClosed(decideAccess(access, vaultId, path)) || neverReadBy(access, vaultId, path) || foreignFolderOf(access, vaultId, path) !== null;

/** The read point's word on single notes, each asked once. */
class Judge {
  private readonly verdicts = new Map<string, boolean>();

  constructor(
    private readonly vault: Pick<MainPluginContext['vault'], 'judgeRead'>,
    private readonly ends: AbortSignal,
  ) {}

  /** Nothing more is judged: the most notes are, or the reading is over. */
  get exhausted(): boolean {
    return this.ends.aborted || this.verdicts.size >= JUDGED_MAX;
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
