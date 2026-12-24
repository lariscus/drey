import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { CLASSIC_ENTRY_PATTERN, ENTRY_TEMPLATE_FILE } from '../../../shared/app-config';
import { VaultService } from '../vault';
import { docKey } from './open-doc';
import { EditorService } from './editor.service';
import { OpenDocsStore } from './open-docs.store';
import { SettingsService } from './settings.service';
import { deepEqual } from '../../../shared/deep-equal';
import { entryPatternFrom } from '../../../shared/entry-compose';

/** One file an entry block may stand in. */
interface EntryPlace {
  readonly vaultId: string | null;
  readonly path: string;
}

/**
 * The entry block (req-527): the file `<templates>/entry.md` of the notes
 * folder when one is chosen (ADR-0149), else of the active vault, else the
 * built-in Classic block: the order quick capture reads it in
 * (`DailyNoteManager.entryPattern`). The slash menu's *Entry* row reads `pattern()` synchronously, so the file is
 * read ahead: on a vault or folder switch and on every vault-change push;
 * while the file is open in a tab, the tab's saved text wins (an own save
 * sends no push). `open()` is Settings → Daily notes' button: it writes the
 * block in effect the first time — the only moment the file (and with it the
 * templates folder) is created.
 */
@Injectable({ providedIn: 'root' })
export class EntryTemplateService {
  private readonly settings = inject(SettingsService);
  private readonly vault = inject(VaultService);
  private readonly store = inject(OpenDocsStore);
  private readonly editor = inject(EditorService);

  /** Where the block is looked for, the file Settings opens first. */
  private readonly places = computed<readonly EntryPlace[]>(
    () => {
      const dir = this.settings.templatesDir();
      const active = this.vault.activeVaultId();
      const notes = this.vault.vaults().find((vault) => vault.notes === true && vault.id !== active);
      const own = { vaultId: active, path: `${dir}/${ENTRY_TEMPLATE_FILE}` };
      return notes === undefined ? [own] : [{ vaultId: notes.id, path: `${notes.templatesDir ?? dir}/${ENTRY_TEMPLATE_FILE}` }, own];
    },
    { equal: deepEqual },
  );

  /** The entry file's vault-relative path. */
  readonly path = computed<string>(() => this.places()[0]!.path);

  /** The text of each place's file, null where there is none; in the order of `places`. */
  private readonly fromDisk = signal<readonly (string | null)[]>([]);
  private reads = 0;

  /** The pattern the Entry row fills: of the first place with a file, the open tab's saved text before the last disk read. */
  readonly pattern = computed<string>(() => {
    const docs = this.store.docs();
    const disk = this.fromDisk();
    const texts = this.places().map(({ vaultId, path }, at) => {
      const key = docKey(vaultId, path);
      return docs.find((doc) => doc.key === key)?.savedContent ?? disk[at] ?? null;
    });
    const text = texts.find((found) => found !== null);
    return text === undefined || text === null ? CLASSIC_ENTRY_PATTERN : entryPatternFrom(text);
  });

  constructor() {
    effect(() => void this.reload(this.places()));
    if (typeof window !== 'undefined' && typeof window.dreyApi?.onVaultChanged === 'function') {
      window.dreyApi.onVaultChanged(() => void this.reload(this.places()));
    }
  }

  /** Writes the block in effect when the file is absent, then opens it as a tab. */
  async open(): Promise<void> {
    const { vaultId, path } = this.places()[0]!;
    const id = vaultId ?? undefined;
    const present = await window.dreyApi.readVaultFileIfPresent(path, id);
    if (present === null) {
      await window.dreyApi.writeVaultFile(path, `${this.pattern()}\n`, id, { announce: true });
    }
    await this.editor.openFile(path, id);
  }

  private async reload(places: readonly EntryPlace[]): Promise<void> {
    if (typeof window === 'undefined' || typeof window.dreyApi?.readVaultFileIfPresent !== 'function') {
      return;
    }
    const read = ++this.reads;
    const texts = await Promise.all(places.map(({ vaultId, path }) => textOf(path, vaultId ?? undefined)));
    if (read === this.reads) {
      this.fromDisk.set(texts);
    }
  }
}

async function textOf(path: string, vaultId: string | undefined): Promise<string | null> {
  try {
    return (await window.dreyApi.readVaultFileIfPresent(path, vaultId))?.content ?? null;
  } catch {
    return null;
  }
}
