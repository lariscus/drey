import type { TopicEntry, TopicMonth, TopicMonthRequest, TopicPage, TopicState, VaultStatus } from '../../shared/ipc-api';
import { i18n } from '../../shared/i18n';
import { dailyDateFromPath } from '../../shared/daily';
import { toLf } from '../../shared/line-endings';
import type { SdkTaskRecord, TaskQueryProvider } from '../../shared/plugin-api';
import { chatsDirsOf, compileSectionMatcher, sectionRecordsFor, type SectionMatcher } from '../../shared/section-search';
import { unreadNames } from '../../shared/shown-indexes';
import { DEFAULT_CHATS_DIR, isChatNotePath } from '../../shared/structural-folders';
import type { OpenDocsBridge } from '../ipc';
import type { SectionIndex } from '../search';
import { byDate, entriesOf, markOf, noteKey, type DatedEntry, type TopicNote } from './note-entries';

/** A page with more entries is folded by month. */
export const FLAT_ENTRIES = 30;
/** How many entries of a month one call brings. */
export const MONTH_PAGE = 50;

export interface TopicPagesDeps {
  /** The index of Search, once it runs. */
  readonly index: () => Promise<SectionIndex>;
  /** The open workspace's folders. */
  readonly vaults: () => readonly VaultStatus[];
  /** The open project's folder for daily notes. */
  readonly dailyDir: () => string;
  readonly read: (path: string, vaultId: string) => Promise<{ readonly content: string }>;
  readonly tabs: Pick<OpenDocsBridge, 'dirty'>;
  /** Null while no plugin knows tasks. */
  readonly tasks: () => TaskQueryProvider | null;
}

interface Topic {
  readonly notes: readonly TopicNote[];
  readonly tasks: readonly SdkTaskRecord[] | null;
  readonly matcher: SectionMatcher;
  readonly unread: readonly string[];
}

/**
 * The topic pages: every section of the open workspace that carries a topic, by date, with the open tasks of those
 * sections. Nothing of a page is kept, each call reads the index anew. A note with unsaved changes counts as it stands
 * in its tab.
 */
export class TopicPages {
  constructor(private readonly deps: TopicPagesDeps) {}

  async page(topic: string): Promise<TopicPage> {
    const found = await this.find(topic);
    const entries = sorted(found, topic);
    const months = monthsOf(entries);
    const byMonth = entries.length > FLAT_ENTRIES;
    return {
      ...stateOf(found),
      notes: new Set(entries.map(noteKey)).size,
      months,
      entries: (byMonth ? inMonth(entries, months[0]!.month).slice(0, MONTH_PAGE) : entries).map(shown),
      byMonth,
      unread: found.unread,
    };
  }

  async state(topic: string): Promise<TopicState> {
    return stateOf(await this.find(topic));
  }

  async month({ topic, month, offset }: TopicMonthRequest): Promise<readonly TopicEntry[]> {
    return inMonth(sorted(await this.find(topic), topic), month).slice(offset, offset + MONTH_PAGE).map(shown);
  }

  /** Brings a note just written into the index at once, so the next page has it. */
  async reread({ vaultId, path }: { readonly vaultId: string; readonly path: string }): Promise<void> {
    const index = await this.deps.index();
    index.reindexFile(vaultId, path, (await this.deps.read(path, vaultId)).content);
  }

  private async find(topic: string): Promise<Topic> {
    const index = await this.deps.index();
    const vaults = this.deps.vaults();
    const matcher = compileSectionMatcher({ tags: [topic], text: '' });
    if (matcher === null) {
      throw new Error(`No topic: ${topic}`);
    }
    await Promise.all(vaults.map(({ id }) => index.ready(id)));
    const chats = chatsDirsOf(vaults);
    const isNote = ({ vaultId, path }: { vaultId: string; path: string }): boolean => !isChatNotePath(path, chats.get(vaultId) ?? DEFAULT_CHATS_DIR);
    const [notes, tasks] = await Promise.all([this.notes(index, vaults), this.openTasks(topic, vaults)]);
    return {
      notes: notes.filter((note) => isNote(note) && note.sections.some((section) => matcher.matches(section))),
      tasks: tasks?.filter(isNote) ?? null,
      matcher,
      unread: unreadNames(vaults, index, (count) => i18n.t('search.unread_more', { count })),
    };
  }

  /** The notes of the index, those with unsaved changes as their tabs hold them. */
  private async notes(index: SectionIndex, vaults: readonly VaultStatus[]): Promise<TopicNote[]> {
    const daily = (vaultId: string, path: string): string | null => this.dailyDay(vaults, vaultId, path);
    const unsaved = (await this.deps.tabs.dirty()).filter(({ vaultId, path }) => index.takes(vaultId, path));
    const inTabs = new Set(unsaved.map(noteKey));
    const vaultIds = vaults.map(({ id }) => id);
    const saved = index.filesInScope({ kind: 'vaults', vaultIds }, null).flatMap(({ vaultId, files }) =>
      [...files].map(([path, sections]) => ({ vaultId, path, sections, daily: daily(vaultId, path), modifiedMs: index.modifiedMs(vaultId, path) ?? Date.now() })),
    );
    return [
      ...saved.filter((note) => !inTabs.has(noteKey(note))),
      ...unsaved.map(({ vaultId, path, content }) => ({
        vaultId,
        path,
        sections: sectionRecordsFor(path, toLf(content)),
        daily: daily(vaultId, path),
        modifiedMs: Date.now(),
      })),
    ];
  }

  /** The notes folder has its own folder for daily notes; every other vault uses the open project's. */
  private dailyDay(vaults: readonly VaultStatus[], vaultId: string, path: string): string | null {
    const own = vaults.find(({ id }) => id === vaultId)?.dailyDir;
    return (own === undefined ? null : dailyDateFromPath(path, own)) ?? dailyDateFromPath(path, this.deps.dailyDir());
  }

  private async openTasks(topic: string, vaults: readonly VaultStatus[]): Promise<SdkTaskRecord[] | null> {
    const provider = this.deps.tasks();
    if (provider === null) {
      return null;
    }
    await provider.whenIndexed?.();
    const tasks = await provider.query({ tag: topic, status: 'open', sort: 'importance' });
    return tasks.filter(({ vaultId }) => vaults.some(({ id }) => id === vaultId));
  }
}

function sorted({ notes, tasks, matcher }: Topic, topic: string): DatedEntry[] {
  const byNote = grouped(tasks ?? [], noteKey);
  return notes.flatMap((note) => entriesOf(note, topic, matcher, byNote.get(noteKey(note)) ?? [])).sort(byDate);
}

function stateOf({ notes, tasks, matcher }: Topic): TopicState {
  return { marks: Object.fromEntries(notes.map((note) => [noteKey(note), markOf(note, matcher)])), tasks };
}

const inMonth = (entries: readonly DatedEntry[], month: string): DatedEntry[] => entries.filter(({ day }) => day.startsWith(month));

function monthsOf(entries: readonly DatedEntry[]): TopicMonth[] {
  return [...grouped(entries, ({ day }) => day.slice(0, 7))].map(([month, own]) => ({ month, count: own.length }));
}

const shown = ({ block: _block, ...entry }: DatedEntry): TopicEntry => entry;

function grouped<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const own = groups.get(key);
    if (own === undefined) {
      groups.set(key, [item]);
    } else {
      own.push(item);
    }
  }
  return groups;
}
