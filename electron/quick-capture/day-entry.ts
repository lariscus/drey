import { composeCapture, withEntryAtEnd } from '../../shared/entry-compose';
import { i18n } from '../../shared/i18n';
import { composeTopicEntry } from '../../shared/topic-entry';
import { formatDate } from '../../shared/timestamp';
import type { DailyNoteManager, DailyNotePlace } from '../daily-note';
import type { OpenDocsBridge } from '../ipc';
import type { NoteManager } from '../note-manager';
import type { ExternalVaultChanges } from '../vault-change-announcer';
import type { VaultManager } from '../vault-manager';

/** How often a note that changes under the entry is read again before the slip says so. */
const TRIES = 5;
/** Who wrote, in the note's local versions. */
const ORIGIN = 'quick-capture';

export interface SlipEntry {
  readonly text: string;
  readonly clipping: Uint8Array | null;
  /** The topic the entry is written under: a bare tag name. */
  readonly topic?: string;
}

export interface DayEntryDeps {
  readonly days: Pick<DailyNoteManager, 'reachablePlaceOf' | 'ensureNote' | 'entryPattern'>;
  readonly vault: Pick<VaultManager, 'readFile' | 'saveAsset' | 'dropAsset'>;
  readonly notes: Pick<NoteManager, 'saveNote'>;
  readonly tabs: Pick<OpenDocsBridge, 'peek' | 'apply'>;
  readonly announce: (changes: ExternalVaultChanges) => void;
}

/** The open note did not say whether it took the entry, so nothing of it may be taken back. */
export class NoAnswerError extends Error {}

/**
 * Adds an entry to the end of the day's note. Whoever holds the newest text of the note gets it:
 *
 * - a tab with unsaved changes takes it as one more unsaved change, so the note is not saved for him and neither text
 *   replaces the other;
 * - otherwise the file is changed under the guard every save has, and an open tab without changes reads it again.
 *
 * Between looking and writing the note may change: then nothing was written, and it looks again. Entries run one
 * after another. Every failure rejects with a reason for the slip, which still holds the text.
 */
export class DayEntryWriter {
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: DayEntryDeps) {}

  /** `now` is the moment of saving: it names the day and the time. Answers the note that has the entry. */
  add(entry: SlipEntry, now: Date = new Date()): Promise<DailyNotePlace> {
    const run = this.last.then(() => this.write(entry, now));
    this.last = run.catch(() => undefined);
    return run;
  }

  private async write({ text, clipping, topic }: SlipEntry, now: Date): Promise<DailyNotePlace> {
    const { days, vault } = this.deps;
    const place = days.reachablePlaceOf(formatDate(now));
    const pattern = await days.entryPattern();
    const picture = clipping === null ? null : await vault.saveAsset(clipping, 'png', place.path, place.vaultId);
    const parts = [text.trimEnd(), ...(picture === null ? [] : [`![](${picture})`])];
    const whole = parts.filter((part) => part !== '').join('\n\n');
    const block = topic === undefined ? composeCapture(whole, pattern, now) : composeTopicEntry(whole, topic, pattern, now);
    try {
      await this.put(place, block, now);
    } catch (error) {
      if (picture !== null && !(error instanceof NoAnswerError)) {
        await vault.dropAsset(picture, place.path, place.vaultId);
      }
      throw error;
    }
    if (picture !== null) {
      this.deps.announce({ vaultId: place.vaultId, changedPaths: [], deletedPaths: [], otherPaths: [besideNote(place.path, picture)] });
    }
    return place;
  }

  private async put(place: DailyNotePlace, block: string, now: Date): Promise<void> {
    for (let attempt = 0; attempt < TRIES; attempt++) {
      const tab = await this.deps.tabs.peek(place.vaultId, place.path);
      if (tab?.dirty === true ? await this.intoTab(place, tab.content, block) : await this.intoFile(place, block, now)) {
        return;
      }
    }
    throw new Error(i18n.t('capture.note_busy'));
  }

  /** Into the tab that holds `content` unsaved; false when it holds another text by now. */
  private async intoTab({ vaultId, path }: DailyNotePlace, content: string, block: string): Promise<boolean> {
    const before = content.replace(/\r\n/g, '\n');
    const change = { before, after: withEntryAtEnd(before, block) };
    const outcome = await this.deps.tabs.apply(vaultId, path, change, { save: false, origin: ORIGIN, reveal: false });
    if (outcome === 'unanswered') {
      throw new NoAnswerError(i18n.t('capture.no_answer'));
    }
    return outcome !== 'refused';
  }

  /** Into the file, made from the template if missing; false when it changed meanwhile. */
  private async intoFile({ vaultId, path }: DailyNotePlace, block: string, now: Date): Promise<boolean> {
    await this.deps.days.ensureNote(formatDate(now), { now, timeHeading: false });
    const { content, modifiedMs } = await this.deps.vault.readFile(path, vaultId);
    const saved = await this.deps.notes.saveNote({
      vaultId,
      path,
      body: withEntryAtEnd(content.replace(/\r\n/g, '\n'), block),
      eol: content.includes('\r\n') ? '\r\n' : '\n',
      baseModifiedMs: modifiedMs,
      origin: ORIGIN,
    });
    if (saved.conflict !== undefined) {
      return false;
    }
    this.deps.announce({ vaultId, changedPaths: [path], deletedPaths: [] });
    return true;
  }
}

/** The vault path of a file named from the note's own folder. */
function besideNote(notePath: string, relative: string): string {
  return `${notePath.slice(0, notePath.lastIndexOf('/') + 1)}${relative}`;
}
