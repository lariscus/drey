import { Injectable, inject } from '@angular/core';
import { dayNamedIn } from '../../../shared/daily';
import { VaultService, newDayInstead } from '../vault';
import { type OpenDoc, docKey, isDirty } from './open-doc';
import { OpenDocsStore } from './open-docs.store';
import { SettingsService } from './settings.service';

/** Days nobody wrote yet, held in a tab of the open project while new ones go to the notes folder (ADR-0149). */
@Injectable({ providedIn: 'root' })
export class DayDraftsService {
  private readonly store = inject(OpenDocsStore);
  private readonly vault = inject(VaultService);
  private readonly settings = inject(SettingsService);

  /** The day a path of the open project names whose note goes to the notes folder; null: it names none, or it stays. */
  dayElsewhere(vaultId: string | null, path: string): string | null {
    return this.instead(vaultId, path) === null ? null : dayNamedIn(path, this.settings.dailyDir());
  }

  /** Before `day` is opened: its draft in the project goes to the notes folder with what was typed; an untouched one closes. */
  async leaveProject(day: string): Promise<void> {
    const held = this.store.docs().filter((doc) => this.dayElsewhere(doc.vaultId, doc.path) === day && isDraft(doc));
    for (const doc of held) {
      if (isDirty(doc)) {
        await this.settled(doc);
      } else {
        this.store.remove(doc.key);
      }
    }
  }

  /**
   * The tab a save writes: a draft of a day in the project is one in the notes folder first. A file that is there, or
   * one that cannot be looked for, keeps its place, and so does a draft whose day is open from the notes folder.
   */
  async settled(doc: OpenDoc): Promise<OpenDoc> {
    const place = isDraft(doc) ? this.instead(doc.vaultId, doc.path) : null;
    const key = place === null ? doc.key : docKey(place.vaultId, place.path);
    if (this.store.has(key) || !(await this.isFree(doc))) {
      return this.store.docFor(doc.key) ?? doc;
    }
    this.store.retarget(doc.key, key);
    return this.store.docFor(key) ?? doc;
  }

  private isFree(doc: OpenDoc): Promise<boolean> {
    return window.dreyApi.readVaultFileIfPresent(doc.path, doc.vaultId ?? undefined).then((file) => file === null, () => false);
  }

  private instead(vaultId: string | null, path: string): { readonly vaultId: string; readonly path: string } | null {
    return newDayInstead(this.vault.vaults(), this.vault.activeVaultId(), this.settings.dailyDir(), { vaultId, path });
  }
}

/** A tab nothing on disk ever stood behind; one whose file went away keeps the time it was read. */
const isDraft = (doc: OpenDoc): boolean => doc.kind === 'text' && !doc.existsOnDisk && doc.modifiedMs === 0;
