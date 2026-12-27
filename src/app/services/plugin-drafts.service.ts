import { Injectable, inject, type OnDestroy } from '@angular/core';
import { DebouncedTask } from './debounced-task';
import { PLUGIN_DRAFTS_BACKUP_ID } from './fixed-backup-ids';
import { LogService } from './log.service';
import { UnsavedTabsService, type LeftChanges, type WaitingChanges } from './unsaved-tabs.service';

/** As the session's copies of unsaved text: soon after a change, and typing without a pause does not put it off for longer. */
const WRITE_DELAY_MS = 700;
const MAX_WAIT_MS = 3000;

interface StoredDraft {
  readonly plugin: string;
  readonly key: string;
  readonly text: string;
}

/** The drafts by plugin and key; the key of the map is both, and nothing else can read as it. */
type Drafts = ReadonlyMap<string, StoredDraft>;

const idOf = (plugin: string, key: string): string => JSON.stringify([plugin, key]);

function isDraft(value: unknown): value is StoredDraft {
  const { plugin, key, text } = (value ?? {}) as Partial<Record<keyof StoredDraft, unknown>>;
  return typeof plugin === 'string' && typeof key === 'string' && typeof text === 'string';
}

/**
 * Text the user typed into something a plugin draws and has not saved (`api.drafts`). The plugin hands it over as it
 * changes, so nobody has to ask the plugin when Drey ends. It lies beside the session's unsaved texts (ADR-0043), all
 * drafts in one file, and is written the same way: soon after a change, before Drey quits or the workspace changes, and
 * at once when the window goes. Only when it cannot be written does the exit ask.
 */
@Injectable({ providedIn: 'root' })
export class PluginDraftsService implements WaitingChanges, OnDestroy {
  private readonly log = inject(LogService);
  /** What the file holds; null until it was read. */
  private stored: Drafts | null = null;
  private reading: Promise<void> | null = null;
  /** What changed and is not in the file yet; a draft with an empty text goes. */
  private readonly changes = new Map<string, StoredDraft>();
  private readonly save = new DebouncedTask(() => void this.write(), WRITE_DELAY_MS, MAX_WAIT_MS);
  private readonly leave = inject(UnsavedTabsService).accompany(this);
  private readonly gone = new AbortController();

  constructor() {
    const { signal } = this.gone;
    window.addEventListener('beforeunload', () => this.writeNow(), { signal });
    document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? this.writeNow() : undefined), { signal });
  }

  ngOnDestroy(): void {
    this.gone.abort();
    this.save.cancel();
    this.leave();
  }

  /** The text kept under `key` for `plugin`, also from an earlier run; null when there is none. */
  async read(plugin: string, key: string): Promise<string | null> {
    const id = idOf(plugin, key);
    if (!this.changes.has(id)) {
      await this.load();
    }
    return (this.changes.get(id) ?? this.stored?.get(id))?.text || null;
  }

  /** Keeps `text` in place of what was kept; an empty one drops it. */
  keep(plugin: string, key: string, text: string): void {
    this.changes.set(idOf(plugin, key), { plugin, key, text });
    this.save.schedule();
  }

  get any(): boolean {
    return this.changes.size > 0;
  }

  /** Writes what waits. A draft that could not be dropped loses nobody's words, so it is not counted. */
  async flushAll(): Promise<LeftChanges> {
    await this.write();
    return { lost: [...this.changes.values()].filter(({ text }) => text !== '').length, kept: 0 };
  }

  // A draft belongs to no tab: closing, moving or deleting one leaves it to its plugin.
  waits(): boolean {
    return false;
  }

  flush(): Promise<boolean> {
    return Promise.resolve(true);
  }

  drop(): void {}
  forget(): void {}
  retarget(): void {}

  private writeNow(): void {
    if (this.any) {
      void this.write();
    }
  }

  /**
   * Sends the drafts at once when the file was read before: the window may be going, and main writes one after the
   * other. A file that is there and cannot be read is not written over; the changes wait for the next try.
   */
  private async write(): Promise<void> {
    this.save.cancel();
    if (this.stored === null) {
      await this.load();
    }
    if (this.stored === null || this.changes.size === 0) {
      return;
    }
    const sent = [...this.changes];
    const next = new Map([...new Map([...this.stored, ...sent])].filter(([, { text }]) => text !== ''));
    try {
      await this.put([...next.values()]);
    } catch (error) {
      this.log.record('error', `the drafts of the plugins could not be written: ${String(error)}`);
      return;
    }
    this.stored = next;
    for (const [id, draft] of sent) {
      if (this.changes.get(id) === draft) {
        this.changes.delete(id);
      }
    }
  }

  private put(drafts: readonly StoredDraft[]): Promise<void> {
    return drafts.length === 0
      ? window.dreyApi.deleteSessionBackups([PLUGIN_DRAFTS_BACKUP_ID])
      : window.dreyApi.writeSessionBackup(PLUGIN_DRAFTS_BACKUP_ID, JSON.stringify(drafts));
  }

  private load(): Promise<void> {
    if (this.stored !== null) {
      return Promise.resolve();
    }
    this.reading ??= this.readFile()
      .then((drafts) => void (this.stored = drafts))
      .catch((error: unknown) => this.log.record('error', `the drafts of the plugins could not be read: ${String(error)}`))
      .finally(() => (this.reading = null));
    return this.reading;
  }

  private async readFile(): Promise<Drafts> {
    const kept = await window.dreyApi.readSessionBackup(PLUGIN_DRAFTS_BACKUP_ID);
    if (kept === null) {
      if ((await window.dreyApi.listSessionBackups()).includes(PLUGIN_DRAFTS_BACKUP_ID)) {
        throw new Error('the file is there and does not open');
      }
      return new Map();
    }
    return new Map(this.parse(kept.content).map((draft) => [idOf(draft.plugin, draft.key), draft]));
  }

  private parse(content: string): StoredDraft[] {
    try {
      const stored: unknown = JSON.parse(content);
      return Array.isArray(stored) ? stored.filter(isDraft) : [];
    } catch {
      // Not the parser's message: it quotes the text.
      this.log.record('error', 'the file with the drafts of the plugins is damaged and starts empty');
      return [];
    }
  }
}
