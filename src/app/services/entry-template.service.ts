import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { CLASSIC_ENTRY_PATTERN, ENTRY_TEMPLATE_FILE } from '../../../shared/app-config';
import { VaultService } from '../vault';
import { docKey } from './open-doc';
import { EditorService } from './editor.service';
import { OpenDocsStore } from './open-docs.store';
import { SettingsService } from './settings.service';
import { frontmatterEnd } from '../../../shared/frontmatter-end';

/** A file's text as an entry pattern: frontmatter and trailing whitespace dropped, `\n` line ends. */
export function entryPatternFrom(content: string): string {
  const text = content.replace(/\r\n/g, '\n');
  const body = text.slice(frontmatterEnd(text)).replace(/^\n+/, '').replace(/\s+$/, '');
  return body === '' ? CLASSIC_ENTRY_PATTERN : body;
}

/**
 * The entry block (req-527): the file `<templates>/entry.md` of
 * the active vault, or the built-in Classic block while it is absent. The
 * slash menu's *Entry* row reads `pattern()` synchronously, so the file is
 * read ahead: on a vault or folder switch and on every vault-change push;
 * while the file is open in a tab, the tab's saved text wins (an own save
 * sends no push). `open()` is Settings → Daily notes' button: it writes the
 * Classic block the first time — the only moment the file (and with it the
 * templates folder) is created.
 */
@Injectable({ providedIn: 'root' })
export class EntryTemplateService {
  private readonly settings = inject(SettingsService);
  private readonly vault = inject(VaultService);
  private readonly store = inject(OpenDocsStore);
  private readonly editor = inject(EditorService);

  /** The entry file's vault-relative path. */
  readonly path = computed<string>(() => `${this.settings.templatesDir()}/${ENTRY_TEMPLATE_FILE}`);

  private readonly fromDisk = signal<string>(CLASSIC_ENTRY_PATTERN);

  /** The pattern the Entry row fills: the open tab's saved text, else the last disk read. */
  readonly pattern = computed<string>(() => {
    const key = docKey(this.vault.activeVaultId(), this.path());
    const open = this.store.docs().find((doc) => doc.key === key);
    return open !== undefined ? entryPatternFrom(open.savedContent) : this.fromDisk();
  });

  constructor() {
    effect(() => {
      this.vault.activeVaultId();
      void this.reload(this.path());
    });
    if (typeof window !== 'undefined' && typeof window.dreyApi?.onVaultChanged === 'function') {
      window.dreyApi.onVaultChanged(() => void this.reload(this.path()));
    }
  }

  /** Writes the Classic block when the file is absent, then opens it as a tab. */
  async open(): Promise<void> {
    const path = this.path();
    const present = await window.dreyApi.readVaultFileIfPresent(path);
    if (present === null) {
      await window.dreyApi.writeVaultFile(path, `${CLASSIC_ENTRY_PATTERN}\n`, undefined, { announce: true });
    }
    await this.editor.openFile(path);
  }

  private async reload(path: string): Promise<void> {
    if (typeof window === 'undefined' || typeof window.dreyApi?.readVaultFileIfPresent !== 'function') {
      return;
    }
    try {
      const file = await window.dreyApi.readVaultFileIfPresent(path);
      this.fromDisk.set(file === null ? CLASSIC_ENTRY_PATTERN : entryPatternFrom(file.content));
    } catch {
      this.fromDisk.set(CLASSIC_ENTRY_PATTERN);
    }
  }
}
