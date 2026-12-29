import { MEMORY_ARCHIVE_DIR, MEMORY_BODY_MAX, MEMORY_TITLE_MAX, NO_USE, isMemoryId, memoryIdFor, memoryLine, memoryText, type MemoryEntry } from '../memory-entry';
import type { MemoryArchiveWhy } from '../memory-dream';
import { entryOfDraft } from '../memory-file';
import { BROUGHT_BACK, agentsEntries, askWord, correcting, correctionsIn, making, mergedEntry, rolesInOrder, settled, type Correction, type EntryDraft, type EntryMerge, type EntryStored, type MemoryWord, type RolesChange, type TidiedWhy } from './agent-entries';
import { MemoryRefused, type CorrectionWord, type MemoryAlone, type MemoryFiles, type MemoryItem, type MemoryLeft, type MemoryStore, type MemoryWords } from './memory-store';
import { ProjectEntries, foundIn, gone, refuseUnsavable, type EntryRead } from './project-entries';

export { projectMemoryLock, type EntryRead } from './project-entries';

/** A title is a glance: a longer sentence is cut there, its whole text stands below. */
const TITLE_SHOWN = 120;

const WHY = { deleted: 'deleted', replaced: 'refuted', undone: 'deleted' } as const;

function itemOf(entry: MemoryEntry): MemoryItem {
  const { id, title, body, source, updated, extra } = entry;
  const by = source.kind === 'owner' ? 'owner' : source.kind === 'pia' ? 'pia' : 'agents';
  const left = extra['archived'];
  return { id, about: 'project', title, text: body === '' ? title : body, date: updated ?? source.date, by, ...(left === undefined ? {} : { left: String(left) }) };
}

const key = (text: string): string => text.replace(/\s+/g, ' ').trim().replace(/[.!…]+$/, '').toLowerCase();

/**
 * Who judges the work of others gets a line only from the owner, and the file does not prove that he ticked the role
 * (`OwnerTicks`). What he presses in this store goes along with his ticks.
 */
export interface JudgeTicks {
  /** Why an entry with these roles may not change now; null when it may. */
  refusal(entry: MemoryEntry): Promise<string | null>;
  /** He changed the entry: what he had ticked counts for its new text. */
  carry(before: MemoryEntry, after: MemoryEntry): Promise<void>;
  /** It lies in the archive as `left`: a file with the same words that turns up again is not his. */
  withdraw(entry: MemoryEntry, left: MemoryEntry): Promise<void>;
  putBack(left: MemoryEntry, back: MemoryEntry): Promise<void>;
}

export interface ProjectMemoryHooks {
  /** After each change, in the words a commit says it with, and with the lock free again; a use count is no change. */
  readonly changed?: (what: string) => Promise<void>;
  /** Absent: no role that judges is ticked anywhere. */
  readonly ticks?: JudgeTicks;
}

/**
 * What is known about a project: `.drey/memory/` in its main folder, one file per entry, the index over them and
 * `archive/` for what left. Crew's agents read and write the same files, so each change reads them again, touches only
 * the files it means and writes the index from what stands there then.
 */
export class ProjectMemory implements MemoryStore {
  private readonly at: ProjectEntries;
  private readonly ticks: JudgeTicks | undefined;

  constructor(
    files: MemoryFiles,
    alone: MemoryAlone,
    now: () => Date,
    { changed = async () => undefined, ticks }: ProjectMemoryHooks = {},
  ) {
    this.at = new ProjectEntries(files, alone, now, changed);
    this.ticks = ticks;
  }

  /** In the order by use, the new ones first. */
  async list(): Promise<readonly MemoryItem[]> {
    return (await this.at.entries()).map(itemOf);
  }

  async removed(): Promise<readonly MemoryItem[]> {
    return (await this.archived()).map(itemOf);
  }

  /** The entries themselves, with roles, source and use, in the order of `list`. */
  read(): Promise<readonly EntryRead[]> {
    return this.at.read();
  }

  /** The entries that left, the newest first. */
  async archived(): Promise<readonly MemoryEntry[]> {
    const day = (entry: MemoryEntry): string => String(entry.extra['archived'] ?? '');
    return [...(await this.at.entries(MEMORY_ARCHIVE_DIR))].sort((a, b) => day(b).localeCompare(day(a)));
  }

  /** Entries that say another one is wrong, where only he may take that one out. */
  async corrections(): Promise<readonly Correction[]> {
    return correctionsIn(await this.at.entries());
  }

  keep(text: string, words: MemoryWords): Promise<{ readonly item: MemoryItem; readonly already: boolean }> {
    return this.at.step(async (entries, date) => {
      const body = fitting(text);
      const same = entries.find((entry) => key(entry.body) === key(body));
      if (same !== undefined) {
        return { item: itemOf(same), already: true };
      }
      const title = memoryLine(body, TITLE_SHOWN);
      const entry: MemoryEntry = { id: await this.at.freeId(title, date), title, body, source: { kind: words === 'confirmed' ? 'pia' : 'owner', date }, use: NO_USE, extra: {} };
      await this.at.put(entry);
      return { item: itemOf(entry), already: false };
    }, ({ item, already }) => (already ? null : `store ${item.id}`));
  }

  /** A new entry with a title, its source and for whom it is: an agent's, or one he wrote on a page. */
  store(draft: EntryDraft): Promise<EntryStored> {
    return this.at.step(async (entries, date): Promise<EntryStored> => {
      const title = memoryLine(draft.title, MEMORY_TITLE_MAX);
      if (title === '') {
        throw new MemoryRefused('empty', 'an entry needs a title');
      }
      const same = entries.find((entry) => key(entry.title) === key(title) && key(entry.body) === key(draft.body));
      if (same !== undefined) {
        return { entry: same, already: true };
      }
      const entry = await this.drafted(draft, title, date);
      return draft.word === 'pressed' || draft.replaces === undefined ? { entry: await this.at.put(entry), already: false } : this.corrected(entry, foundIn(entries, draft.replaces), { free: draft.by === 'run' ? agentsEntries(entries) : [], date });
    }, ({ entry, already }) => (already ? null : `store ${entry.id}`));
  }

  /** He pressed: the entry is his from then on, and what he ticked for who judges goes along. */
  change(id: string, words: { readonly title?: string; readonly text: string }): Promise<MemoryItem> {
    return this.at.step(async (entries, date) => {
      const entry = foundIn(entries, id);
      const named = memoryLine(words.title ?? '', MEMORY_TITLE_MAX);
      const body = fitting(words.text, named);
      const title = named || memoryLine(body, TITLE_SHOWN);
      const changed: MemoryEntry = { ...entry, title, body, source: { ...entry.source, kind: 'owner' }, updated: date };
      await this.refuseUnproven(entry);
      await this.at.refuseBroken(id);
      if (title !== entry.title || body !== entry.body) {
        refuseUnsavable(changed);
        await this.at.archive(entry, 'refuted', date);
      }
      await this.at.put(changed);
      await this.ticks?.carry(entry, foundIn(await this.at.entries(), id));
      return itemOf(changed);
    }, () => `edit ${id}`);
  }

  /** For whom the entry is; none named: for nobody. What he pressed makes the entry his. */
  setRoles(id: string, { word, roles }: RolesChange): Promise<MemoryEntry> {
    return this.at.step(async (entries, date) => {
      const entry = foundIn(entries, id);
      askWord([entry], entries, word);
      await this.at.refuseBroken(id);
      const changed: MemoryEntry = { ...entry, roles: rolesInOrder(word === 'pressed' ? roles : making(roles)), ...(word === 'pressed' ? { source: { ...entry.source, kind: 'owner' as const }, updated: date } : {}) };
      await this.at.put(changed);
      return changed;
    }, () => `roles of ${id}`);
  }

  settle(id: string, how: CorrectionWord): Promise<void> {
    return this.at.step(async (entries, date) => {
      const found = correctionsIn(entries).find(({ entry }) => entry.id === id);
      if (found === undefined) {
        throw gone(id);
      }
      if (how === 'drop') {
        await this.refuseUnproven(found.entry);
        return void (await this.leaves(found.entry, 'deleted', date));
      }
      await this.at.refuseBroken(id);
      if (how === 'replace') {
        await this.leaves(found.old, 'refuted', date, id);
      }
      await this.at.put(settled(found.entry, how === 'replace' ? found.old : undefined));
    }, () => ({ replace: `correct with ${id}`, both: `keep both beside ${id}`, drop: `delete ${id}` })[how]);
  }

  /** Several entries become one, and they leave for the archive. Nothing is written when one of them is gone or may not go. */
  merge(merge: EntryMerge, word: MemoryWord): Promise<MemoryEntry> {
    return this.at.step(async (entries, date) => {
      const originals = await this.going(entries, merge.ids, word);
      const title = memoryLine(merge.title, MEMORY_TITLE_MAX);
      if (title === '' || originals.length === 0) {
        throw new MemoryRefused('empty', 'a merged entry needs a title and what it is made of');
      }
      const merged = mergedEntry({ ...merge, title, body: fitting(merge.body) }, originals, { id: await this.at.freeId(title, date), date, word });
      await this.at.put(merged);
      for (const entry of originals) {
        await this.at.leave(entry, merge.why, date, merged.id);
      }
      return merged;
    }, ({ id }) => `merge ${merge.ids.join(', ')} into ${id}`);
  }

  /** Entries of agents leave for the archive without his click. */
  putAway(ids: readonly string[], why: TidiedWhy): Promise<void> {
    return this.at.step(async (entries, date) => {
      for (const entry of await this.going(entries, ids, 'agent')) {
        await this.at.leave(entry, why, date);
      }
    }, () => (ids.length === 0 ? null : `put away ${ids.join(', ')}`));
  }

  remove(id: string, why: MemoryLeft, by?: string): Promise<MemoryItem> {
    return this.at.step(async (entries, date) => {
      const entry = foundIn(entries, id);
      await this.refuseUnproven(entry);
      return itemOf(await this.leaves(entry, WHY[why], date, by));
    }, () => (by === undefined ? `delete ${id}` : `correct ${id} with ${by}`));
  }

  /** He takes it out of the archive: from then on no tidying and no agent puts it away again. */
  restore(id: string): Promise<MemoryItem> {
    return this.at.step(async (entries, date) => {
      const old = isMemoryId(id) ? (await this.at.entries(MEMORY_ARCHIVE_DIR)).find((entry) => entry.id === id) : undefined;
      if (old === undefined) {
        throw gone(id);
      }
      await this.refuseUnproven(old);
      await this.at.refuseBroken(id, MEMORY_ARCHIVE_DIR);
      const { extra, ...entry } = old;
      const kept = Object.fromEntries(Object.entries(extra).filter(([name]) => !['archived', 'archived-why', 'merged-into'].includes(name)));
      const back: MemoryEntry = { ...entry, id: entries.some((live) => live.id === id) ? memoryIdFor(entry.title, date, new Set([...entries.map((live) => live.id), id])) : id, extra: { ...kept, [BROUGHT_BACK]: date } };
      await this.at.put(back);
      await this.at.forget(id);
      await this.ticks?.putBack(old, back);
      return itemOf(back);
    }, (item) => `restore ${item.id}`);
  }

  /** Counts that these were read, once a day each: what helps stays in front. */
  used(ids: readonly string[]): Promise<void> {
    return this.at.step(async (entries, date) => {
      for (const entry of entries.filter(({ id, use }) => ids.includes(id) && use.lastUsed !== date)) {
        await this.at.count({ ...entry, use: { ...entry.use, used: entry.use.used + 1, lastUsed: date } });
      }
    });
  }

  /** Counts that this one helped, as often as an agent says so. */
  useful(id: string): Promise<MemoryEntry> {
    return this.at.step(async (entries, date) => {
      const entry = foundIn(entries, id);
      const counted = { ...entry, use: { ...entry.use, useful: entry.use.useful + 1, lastUsed: date } };
      await this.at.count(counted);
      return counted;
    });
  }

  private async drafted(draft: EntryDraft, title: string, date: string): Promise<MemoryEntry> {
    const id = await this.at.freeId(title, date);
    const roles = draft.roles === undefined ? {} : { roles: rolesInOrder(draft.word === 'pressed' ? draft.roles : making(draft.roles)) };
    if (draft.word === 'pressed') {
      return { ...entryOfDraft(id, { title, body: fitting(draft.body, title), ...roles, source: { kind: 'owner', date } }) };
    }
    const { by, ticket, run } = draft;
    const source = { kind: by, ...(ticket === undefined ? {} : { ticket }), ...(run === undefined ? {} : { run }), date };
    const entry = entryOfDraft(id, { title, body: draft.body, ...roles, source });
    fitting(entry.body);
    return entry;
  }

  /** The new entry in the place of `old`, or beside it where only his click may take that one out. */
  private async corrected(entry: MemoryEntry, old: MemoryEntry, { free, date }: { readonly free: readonly MemoryEntry[]; readonly date: string }): Promise<EntryStored> {
    if (!free.includes(old)) {
      return { entry: await this.at.put(correcting(entry, old.id)), already: false, stays: old };
    }
    await this.at.refuseBroken(old.id);
    const put = await this.at.put({ ...entry, extra: { replaces: old.id } });
    await this.at.leave(old, 'refuted', date, entry.id);
    return { entry: put, already: false };
  }

  private async leaves(entry: MemoryEntry, why: MemoryArchiveWhy, date: string, by?: string): Promise<MemoryEntry> {
    await this.at.refuseBroken(entry.id);
    const left = await this.at.leave(entry, why, date, by);
    await this.ticks?.withdraw(entry, left);
    return left;
  }

  private async refuseUnproven(entry: MemoryEntry): Promise<void> {
    const why = (await this.ticks?.refusal(entry)) ?? null;
    if (why !== null) {
      throw new MemoryRefused('unreadable', why);
    }
  }

  /** The entries that are about to leave, each asked first, so that either all go or none. */
  private async going(entries: readonly MemoryEntry[], ids: readonly string[], word: MemoryWord): Promise<readonly MemoryEntry[]> {
    const meant = [...new Set(ids)].map((id) => foundIn(entries, id));
    askWord(meant, entries, word);
    for (const { id } of meant) {
      await this.at.refuseBroken(id);
    }
    return meant;
  }
}

/** His text as the file holds it. A title may say it all. */
function fitting(text: string, title = ''): string {
  const body = memoryText(text);
  if (body === '' && title === '') {
    throw new MemoryRefused('empty', 'an entry needs a text');
  }
  if (body.length > MEMORY_BODY_MAX) {
    throw new MemoryRefused('long', `an entry has at most ${MEMORY_BODY_MAX} characters`);
  }
  return body;
}
