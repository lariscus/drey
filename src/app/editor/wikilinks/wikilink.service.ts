import { Injectable, Injector, effect, inject, untracked } from '@angular/core';
import { pdfExtension } from '../../../../shared/asset-name';
import { headingLine } from '../../../../shared/heading-line';
import { namesKnownFile } from '../../../../shared/known-file';
import type { LinkTargetClaim } from '../../../../shared/plugin-api/renderer';
import { linkAnchor, linkPathPart } from '../../../../shared/vault-link';
import { NOTE_FILE, type LinkLocation } from '../../../../shared/wikilinks';
import { I18nService } from '../../i18n';
import { PdfPageRequests } from '../../pdf-viewer';
import { DayDraftsService } from '../../services/day-drafts.service';
import { EditorService, docKey } from '../../services/editor.service';
import { FileOpenerRegistry } from '../../services/file-opener-registry.service';
import { LinkTargetRegistry } from '../../services/link-target-registry.service';
import { MissingNoteService } from '../../services/missing-note.service';
import type { OpenDoc } from '../../services/open-doc';
import { VaultService } from '../../vault';
import type { WikilinkCandidate, WikilinkHint } from '@markdown-surface/wikilink';
import { LinkLocator } from './link-locator.service';

/**
 * Follows `[[wikilinks]]` (req-20); `LinkLocator` says where one leads. In
 * order: the note of that name, another file of that name, a target a plugin
 * claims (a ticket, also one it cannot open now). What nobody knows becomes a new note in the LINKING
 * NOTE'S vault (one made in another vault would leave the link unresolved
 * for good), but a day's note goes where new daily notes go -- unless it names a file that is no note (`paper.pdf`), or the
 * document has no vault: then the owner is told, and nothing is created.
 * While something could not be read, the note may be there: the owner is asked.
 */
@Injectable({ providedIn: 'root' })
export class WikilinkService {
  private readonly vault = inject(VaultService);
  private readonly editor = inject(EditorService);
  private readonly dayDrafts = inject(DayDraftsService);
  private readonly fileOpeners = inject(FileOpenerRegistry);
  private readonly claims = inject(LinkTargetRegistry);
  private readonly locator = inject(LinkLocator);
  private readonly missing = inject(MissingNoteService);
  private readonly pdfPages = inject(PdfPageRequests);
  private readonly i18n = inject(I18nService);

  /** {@link LinkLocator.revision} */
  readonly revision = this.locator.revision;

  private readonly injector = inject(Injector);

  /** Calls `listener` whenever a link may lead somewhere else than before. */
  onChange(listener: () => void): () => void {
    let last = untracked(this.revision);
    const watch = effect(
      () => {
        const now = this.revision();
        if (now !== last) {
          last = now;
          untracked(listener);
        }
      },
      { injector: this.injector, manualCleanup: true },
    );
    return () => watch.destroy();
  }

  /** {@link LinkLocator.inspect} */
  inspect(rawTarget: string, fromVaultId: string | null, fromPath: string | null): WikilinkHint | null {
    return this.locator.inspect(rawTarget, fromVaultId, fromPath);
  }

  /** {@link LinkLocator.locate} */
  locate(rawTarget: string, fromVaultId: string | null, fromPath: string | null): LinkLocation | null {
    return this.locator.locate(rawTarget, fromVaultId, fromPath);
  }

  /** The path of what a link opens, or null when unknown. */
  resolve(rawTarget: string, fromVaultId: string | null, fromPath: string | null): string | null {
    return this.locate(rawTarget, fromVaultId, fromPath)?.path ?? null;
  }

  /** {@link LinkLocator.noteNames} */
  noteNames(vaultId: string | null, fromPath: string | null = null): WikilinkCandidate[] {
    return this.locator.noteNames(vaultId, fromPath);
  }

  /** {@link LinkLocator.linkTo} */
  linkTo(path: string, vaultId: string | null, fromPath: string | null): string {
    return this.locator.linkTo(path, vaultId, fromPath);
  }

  /** {@link LinkLocator.markdownTarget} */
  markdownTarget(href: string, vaultId: string | null, fromPath: string | null): string | null {
    return this.locator.markdownTarget(href, vaultId, fromPath);
  }

  /**
   * A click on a Markdown link to a path or a `#heading`, in the document `from`. A place it names is
   * reached as in a wikilink; without one a tab that is open already stays where it is.
   */
  async openMarkdownLink(href: string, from: Pick<OpenDoc, 'key' | 'vaultId' | 'path' | 'bufferContent'> | null): Promise<void> {
    const anchor = linkAnchor(href);
    if (linkPathPart(href) === null) {
      const line = from === null || anchor === null ? null : headingLine(from.bufferContent, anchor);
      if (from !== null && line !== null) {
        this.editor.revealLine(from.key, line);
      }
      return;
    }
    const path = this.markdownTarget(href, from?.vaultId ?? null, from?.path ?? null);
    if (path === null) {
      return;
    }
    if (anchor === null) {
      await this.editor.openFile(path, from?.vaultId ?? undefined);
    } else {
      await this.openAt(path, anchor, from?.vaultId ?? this.vault.activeVaultId());
    }
  }

  /** The hover text of a link in `vaultId` that leads nowhere: whether a click creates a note or not. */
  missingTitle(target: string, vaultId: string | null): string {
    const claim = this.claims.claim(target);
    if (claim !== null) {
      return claim.title;
    }
    if (this.namesFile(target)) {
      return this.i18n.t('links.title.missing_file', { target });
    }
    const isUnsure = vaultId !== null && this.missing.unreadPlaces({ target, vaultIds: this.locator.searchedVaults(vaultId) }).length > 0;
    return this.i18n.t(isUnsure ? 'links.title.missing_unsure' : 'links.title.missing', { target });
  }

  /** The full editor flow of a click, see the class. `anchor` opens a note at its `#heading`. */
  async open(
    target: string,
    anchor: string | null,
    fromVaultId: string | null,
    fromPath: string | null,
  ): Promise<void> {
    const located = this.locate(target, fromVaultId, fromPath);
    if (located !== null) {
      await this.openAt(located.path, anchor, located.vaultId);
      return;
    }
    const claim = this.claims.claim(target);
    if (claim !== null) {
      await this.openClaimed(claim, target, anchor);
      return;
    }
    if (target.trim() === '') {
      if (fromVaultId !== null) {
        this.editor.error.set(this.i18n.t('links.cannot_create', { target }));
      }
      return;
    }
    if (fromVaultId === null) {
      this.editor.error.set(this.i18n.t('links.cannot_follow', { target }));
      return;
    }
    await this.openMissing(target, anchor, fromVaultId, fromPath);
  }

  private async openClaimed(claim: LinkTargetClaim, target: string, anchor: string | null): Promise<void> {
    try {
      await claim.open(anchor);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.editor.error.set(this.i18n.t('links.cannot_open', { target, reason }));
    }
  }

  /** Nothing Drey knows of: a file may be new since the last look, so the vault is read again before a note is made. */
  private async openMissing(target: string, anchor: string | null, vaultId: string, fromPath: string | null): Promise<void> {
    await this.vault.reloadTree(vaultId);
    const located = this.locate(target, vaultId, fromPath);
    if (located !== null) {
      await this.openAt(located.path, anchor, located.vaultId);
    } else if (this.namesFile(target)) {
      this.editor.error.set(this.i18n.t('links.file_not_found', { target }));
    } else if (await this.missing.mayCreate({ target, vaultIds: this.locator.searchedVaults(vaultId) })) {
      await this.createAndOpen(target, vaultId);
    }
  }

  private namesFile(target: string): boolean {
    const name = target.trim();
    return !NOTE_FILE.test(name) && (namesKnownFile(name) || this.fileOpeners.find(name) !== null);
  }

  private async openAt(path: string, anchor: string | null, vaultId: string | null): Promise<void> {
    const line = anchor !== null && NOTE_FILE.test(path) ? await this.lineOf(path, anchor, vaultId) : 1;
    await this.editor.openFileAt(path, line ?? 1, vaultId ?? undefined);
    const page = pdfExtension(path) === null ? null : /^page=(\d+)$/.exec(anchor?.trim() ?? '');
    if (page !== null) {
      this.pdfPages.show(docKey(vaultId ?? this.vault.activeVaultId(), path), Number(page[1]));
    }
  }

  /**
   * The 1-based line of the heading `anchor` names -- the open buffer
   * first, so unsaved edits count, else the file from disk. Null when the
   * note has no such heading (the caller opens at the top).
   */
  private async lineOf(
    path: string,
    anchor: string,
    vaultId: string | null,
  ): Promise<number | null> {
    let text: string | null = this.editor.docFor(docKey(vaultId, path))?.bufferContent ?? null;
    if (text === null) {
      try {
        text = await this.vault.readTextFile(path, vaultId ?? undefined);
      } catch {
        return null;
      }
    }
    return headingLine(text, anchor);
  }

  /** Creates the note in `vaultId`'s vault and opens it. */
  private async createAndOpen(target: string, vaultId: string): Promise<void> {
    const clean = target.trim();
    if (
      clean.includes('\\') ||
      clean.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
    ) {
      this.editor.error.set(this.i18n.t('links.cannot_create', { target }));
      return;
    }
    const path = NOTE_FILE.test(clean) ? clean : `${clean}.md`;
    const day = this.dayDrafts.dayElsewhere(vaultId, path);
    if (day !== null) {
      await this.editor.openDailyNote(day);
      return;
    }
    try {
      await this.vault.createEntry('file', path, vaultId);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Lost a race -- the file exists by now; opening it is still right.
      if (!/already exists/i.test(message)) {
        this.editor.error.set(message);
        return;
      }
    }
    await this.editor.openFile(path, vaultId);
  }
}
