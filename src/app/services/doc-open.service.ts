import { Injectable, inject, signal } from '@angular/core';
import { imageExtension, pdfExtension } from '../../../shared/asset-name';
import { dailyPathFor } from '../../../shared/daily';
import { externalDocumentExtension } from '../../../shared/external-document';
import { externalDocKey } from '../../../shared/external-open';
import type { ExternalFileContent, VaultFileContent } from '../../../shared/ipc-api';
import type { DocSplit } from '../../../shared/plugin-api/renderer';
import { EditorPrefsService } from '../editor/editor-prefs.service';
import { PaneService } from '../panes';
import { PagerService } from '../panes';
import { VaultService } from '../vault';
import { DayDraftsService } from './day-drafts.service';
import { FileOpenerRegistry } from './file-opener-registry.service';
import {
  OpenDoc,
  baseName,
  docKey,
  helpDoc,
  isMarkdownPath,
  isReplaceable,
  pluginDoc,
  splitEol,
  textDoc,
  viewerDoc,
} from './open-doc';
import { OpenDocsStore } from './open-docs.store';
import { SettingsService } from './settings.service';

/** The band entry an "open beside" keeps in view, and how many columns were in view when it was asked. */
interface BesideAnchor {
  readonly paneId: string;
  readonly shown: number;
  /** His own "open beside", not a plugin's `split`: it asks for the extra column. */
  readonly asked: boolean;
  /** The document shown in the area to the right: beside means there, and no column is added. */
  readonly right: string | null;
}

/**
 * Opens documents as tabs: vault files by kind (plugin opener, external
 * program, image, PDF, text), files outside any vault, daily notes,
 * scratch and help tabs -- and decides which tab an open replaces
 * (milestone 32) and which tabs are pinned against that.
 */
@Injectable({ providedIn: 'root' })
export class DocOpenService {
  private readonly store = inject(OpenDocsStore);
  private readonly vault = inject(VaultService);
  private readonly dayDrafts = inject(DayDraftsService);
  private readonly panes = inject(PaneService);
  private readonly pager = inject(PagerService);
  private readonly prefs = inject(EditorPrefsService);
  private readonly settings = inject(SettingsService);
  private readonly fileOpeners = inject(FileOpenerRegistry);

  /** id + target for `openFileAt`; `id === 0` means "nothing pending". */
  readonly revealRequest = signal<{ id: number; key: string; line: number }>({
    id: 0,
    key: '',
    line: 1,
  });

  private get api() {
    return typeof window !== 'undefined' ? window.dreyApi : undefined;
  }

  /**
   * Opens a file in a tab. `vaultId` defaults to the active vault. If it's
   * already open, just activates that tab. Never prompts -- a dirty buffer
   * for another file stays in memory.
   *
   * Tab replacement (milestone 32): when the new file opens, the focused
   * pane's *clean* active tab is closed with it -- following documents
   * replaces the view instead of accumulating tabs. A dirty focused tab
   * stays and the new file opens alongside. Only file-view kinds qualify
   * (see {@link replacedTabCandidate}); the already-open reveal path never
   * closes anything, and a failed read keeps the tab. Internal composition
   * flows pass `keepFocused: true`: the session restore reopens the whole
   * saved tab set, `saveAs` swaps the tab itself, and the Files panel's
   * multi-select open replaces only on its first call.
   *
   * `prefetched` (milestone 61): a file read already in flight (the
   * session restore fires all of its reads in parallel) — the content is
   * used as-is instead of a second read. The raw (CRLF-intact) content,
   * exactly as `readVaultFile` would return it.
   *
   * `pinned`: the new tab is pinned right away (the Files tree's
   * "Open in new tab") -- never the tab another open replaces, and the pin
   * rides the session snapshot. An already-open tab is revealed and pinned.
   *
   * `split` (SDK 1.35; both values read as `'right'` since req-768): the tab enters the band right
   * after the caret's document, which stays the active one when the aperture shows two columns or
   * more -- the new tab is its neighbour, with the caret; with one column it becomes the active
   * one, as every opened document does. An already-open tab reveals; from two columns on it moves to
   * stand right after the caret's document, which stays active (req-890: a ticket clicked on the board
   * opens beside the board). A focused dock band opens it there plainly. A split-open never replaces the focused document
   * (it asked to open ALONGSIDE), and a file a plugin opener claims (or an external document)
   * ignores the option: no base tab is added on those paths.
   *
   * With an area to the right (ADR-0156) a new tab opens there instead, and no column is added.
   *
   * `besideAsked`, with `split`: his own gesture "open beside" (`Ctrl+Enter` in the quick switcher), which
   * asks for one column more than shown (`PagerService.openBeside`). The app's own option, not the SDK's: no
   * plugin's open passes it on. A plugin opener's tab then lands beside too, when it adds it at once.
   *
   * `beside` (SDK 1.37): an open tab's path identity (resolved like
   * `documents.get`). Its pane takes focus BEFORE the landing decision,
   * so the replaced-tab victim is picked from that pane and the new tab
   * enters right after it. An anchor
   * that is not open is a no-op -- the focused pane decides, as before.
   */
  async openFile(
    relativePath: string,
    vaultId?: string,
    opts: {
      keepFocused?: boolean;
      prefetched?: VaultFileContent;
      pinned?: boolean;
      split?: DocSplit;
      besideAsked?: boolean;
      beside?: string;
      /** SDK 1.71: a tab opened new lands in this mode instead of the default; an open tab keeps its own. */
      viewMode?: 'view';
    } = {},
  ): Promise<void> {
    if (!this.api) {
      return;
    }
    // The anchor pane takes focus first: everything below (the victim
    // pick, the add) then addresses that pane, never whatever happened
    // to be focused when the call came in.
    this.focusAnchor(opts.beside);
    // A split-open is an explicit "alongside" request: the focused
    // document is never replaced.
    const victim = opts.keepFocused === true || opts.split !== undefined ? null : this.replacedTabCandidate();
    const pin = opts.pinned === true ? { pinned: true } : {};
    const resolvedVault = vaultId ?? this.vault.activeVaultId();
    const key = docKey(resolvedVault, relativePath);
    // A new tab enters the band right after the caret's document
    // (`OpenDocsStore.add`); a split-open names that document as the one that stays active.
    const stays = this.activeToKeep(opts.split, opts.besideAsked);
    if (this.store.has(key)) {
      // Already open -- reveal it (focus + activate whichever pane has it;
      // a document lives in one pane at a time, see `PaneService`). A pin
      // request still applies ("Open in new tab" on an already-open file
      // means reveal + pin -- the "keep this one" intent lands either way).
      this.reveal(key, stays);
      if (opts.pinned === true) {
        this.setPinned(key, true);
      }
      return;
    }

    // A plugin that claims this name suffix opens it as its own doc kind
    // (SDK 1.16, ADR-0064) -- asked first, because `.drawio.svg` would
    // otherwise be an image.
    this.land(stays);
    if (this.fileOpeners.open(relativePath, resolvedVault)) {
      if (stays?.asked === true) {
        this.keepActive(stays);
      }
      this.closeReplacedTab(victim);
      return;
    }

    // An Office document (or another type on the allowlist) opens in its
    // own program, not in a tab (ADR-0066) -- so no tab is replaced either.
    if (externalDocumentExtension(relativePath)) {
      if (stays !== null) {
        this.panes.focus(stays.paneId);
      }
      try {
        await this.api.openVaultFileExternally(relativePath, resolvedVault ?? undefined);
      } catch (err) {
        this.store.fail(err);
      }
      return;
    }

    // An image file opens as a viewer tab -- never read as text (that used
    // to open a mojibake buffer that Ctrl+S would write back). Same for a
    // PDF: the built-in (PDFium) viewer tab.
    const viewerKind = imageExtension(relativePath) ? 'image' : pdfExtension(relativePath) ? 'pdf' : null;
    if (viewerKind !== null) {
      this.store.add({ ...viewerDoc(viewerKind, relativePath, resolvedVault), ...pin });
      this.keepActive(stays);
      this.closeReplacedTab(victim);
      return;
    }

    this.store.isLoading.set(true);
    this.store.error.set(null);
    try {
      const { content, modifiedMs, title, otherEncoding } =
        opts.prefetched ??
        (await this.api.readVaultFile(relativePath, resolvedVault ?? undefined));
      this.store.add({
        ...this.makeDoc(relativePath, resolvedVault, content, modifiedMs, true),
        ...(opts.viewMode !== undefined && isMarkdownPath(relativePath) ? { viewMode: opts.viewMode } : {}),
        ...(title === undefined ? {} : { name: title }),
        ...(otherEncoding === true ? { otherEncoding } : {}),
        ...pin,
      });
      this.keepActive(stays);
      this.closeReplacedTab(victim);
    } catch (err) {
      this.store.fail(err);
    } finally {
      this.store.isLoading.set(false);
    }
  }

  /**
   * Opens `relativePath` and asks the editor to put the caret at the start
   * of 1-based `line` (a tag-search hit lands here). The `Editor` component
   * consumes `revealRequest` once the buffer for that document is loaded.
   * `opts.split` opens the tab as the neighbour of the active document, `opts.beside`
   * anchors the landing on an open tab's pane (see {@link openFile}).
   */
  async openFileAt(
    relativePath: string,
    line: number,
    vaultId?: string,
    opts?: { split?: DocSplit; besideAsked?: boolean; beside?: string; viewMode?: 'view' },
  ): Promise<void> {
    await this.openFile(relativePath, vaultId, opts);
    const key = docKey(vaultId ?? this.vault.activeVaultId(), relativePath);
    if (this.store.has(key)) {
      this.revealLine(key, line);
    }
  }

  /** Asks the editor that shows the open tab `key` to put the caret at the start of 1-based `line`. */
  revealLine(key: string, line: number): void {
    this.revealRequest.update((r) => ({ id: r.id + 1, key, line }));
  }

  /**
   * Opens a file the OS handed to Drey that sits in NO registered vault
   * (ADR-0054): a pinned, editable tab keyed `external://<path>` that saves
   * back to that path. Main only serves the read (and write) for paths it
   * collected from the OS itself. Already open
   * -> just reveal it. Being pinned, it is never the tab another file
   * replaces, and opening it never replaces the focused tab either.
   * `split` / `beside` (SDK 1.158, req-890) land it as {@link openFile} does; `prefetched` is a read that was made already.
   */
  async openExternalFile(absolutePath: string, opts: { viewMode?: 'view'; split?: DocSplit; beside?: string; prefetched?: ExternalFileContent } = {}): Promise<void> {
    if (!this.api) {
      return;
    }
    const key = externalDocKey(absolutePath);
    this.focusAnchor(opts.beside);
    const stays = this.activeToKeep(opts.split);
    if (this.store.has(key)) {
      this.reveal(key, stays);
      return;
    }
    this.store.isLoading.set(true);
    this.store.error.set(null);
    try {
      const { content, modifiedMs, title, routed, readOnly, otherEncoding } = opts.prefetched ?? (await this.api.readExternalFile(absolutePath));
      const doc = this.makeDoc(absolutePath, null, content, modifiedMs, true);
      this.land(stays);
      this.store.add({
        ...doc,
        key,
        // A plugin's route names the file (req-725: a ticket is `T-0017 · title`).
        name: title ?? baseName(absolutePath.replace(/\\/g, '/')),
        ...(opts.viewMode !== undefined && isMarkdownPath(absolutePath) ? { viewMode: opts.viewMode } : {}),
        external: true,
        ...(routed === true ? { routed: true } : {}),
        ...(readOnly === true ? { readOnly: true } : {}),
        ...(otherEncoding === true ? { otherEncoding } : {}),
        pinned: true,
      });
      this.keepActive(stays);
    } catch (err) {
      this.store.fail(err);
    } finally {
      this.store.isLoading.set(false);
    }
  }

  /**
   * The tab of an external file that cannot be read now (gone, its drive not connected), for the unsaved text the
   * session kept of it: under its own path, on the state it was last read in (`base`). Its save asks when the file
   * is there again; without the file main says so, and "Save as…" keeps the text elsewhere.
   */
  openLostExternal(absolutePath: string, base: { content: string; modifiedMs: number } | undefined): void {
    this.store.add({
      ...this.makeDoc(absolutePath, null, base?.content ?? '', base?.modifiedMs ?? 0, false),
      key: externalDocKey(absolutePath),
      name: baseName(absolutePath.replace(/\\/g, '/')),
      external: true,
      pinned: true,
    });
  }

  /**
   * Opens (or replaces) an unsaved **draft** tab at `path` holding
   * arbitrary generated content -- e.g. the tag-search results document.
   * Nothing hits disk until the user saves it. The tab is **dirty from the
   * start** (`savedContent` empty) so the Save button is live without a
   * throwaway edit first; `save()` routes it to `saveAs()` (`askOnSave`).
   */
  openScratch(path: string, content: string): void {
    const normalized = splitEol(content).text;
    if (this.store.has(path)) {
      this.store.patch(path, {
        savedContent: '',
        bufferContent: normalized,
        existsOnDisk: false,
        askOnSave: true,
      });
      this.panes.open(path);
      return;
    }
    const doc = this.makeDoc(path, null, normalized, 0, false, true);
    this.store.add({ ...doc, savedContent: '' });
  }

  /**
   * Reopens a never-saved draft of a vault file (a daily note from the template) from its session backup, under its
   * own vault key: the key the restored layout knows it by. Its first save writes its own path, as before the reload.
   * `dirty` is what it was before: an untouched template comes back clean, so it never raises the exit prompt.
   */
  restoreDraft(vaultId: string, path: string, content: string, dirty: boolean): void {
    if (this.store.has(docKey(vaultId, path))) {
      return;
    }
    const doc = this.makeDoc(path, vaultId, content, 0, false);
    this.store.add(dirty ? { ...doc, savedContent: '' } : doc);
  }

  /**
   * File -> "New note". Opens a blank scratch tab; the first save prompts
   * for a location inside the vault (`askOnSave`).
   */
  newUntitled(): void {
    let name = 'untitled.md';
    let n = 2;
    while (this.store.has(name)) {
      name = `untitled-${n++}.md`;
    }
    this.openScratch(name, '');
  }

  /**
   * Opens the in-app help document at `path` (its own vault-less key, so
   * `help/manual.md` cannot collide with a vault tab) under the tab title
   * `name`, read-only and pinned (see `OpenDoc.help`, ADR-0070). Clean by
   * construction, so close/save/exit never prompt. An already-open tab is
   * revealed and its content refreshed (a re-fetch after an app update).
   */
  openHelpDoc(path: string, name: string, content: string, assetBase = ''): void {
    const normalized = splitEol(content).text;
    if (this.store.has(path)) {
      this.store.patch(path, { savedContent: normalized, bufferContent: normalized });
      this.panes.open(path);
      return;
    }
    this.store.add(helpDoc(path, name, normalized, assetBase));
  }

  /**
   * Opens the daily note for `dateStr` (`YYYY-MM-DD`): the one in the notes
   * folder when one is chosen (ADR-0149), else the one the open project has,
   * each under its configured daily folder (`AppConfig.daily.dir`, default
   * `daily/`). If the file exists -- nested, or as a legacy flat file
   * inside that folder -- it's opened normally; otherwise a **draft** tab
   * in the first of these folders
   * is opened from the template -- nothing hits disk until the user types
   * and saves. Whatever an older folder setting wrote is never read here.
   *
   * Same tab replacement as {@link openFile}: clicking through the calendar
   * follows days instead of accumulating one clean tab per day.
   * `beforeDraft` hears the key and the text of a new draft before its tab shows.
   */
  async openDailyNote(dateStr: string, beforeDraft: (key: string, text: string) => void): Promise<void> {
    if (!this.api) {
      return;
    }
    await this.vault.knowFolders().catch(() => undefined);
    await this.dayDrafts.leaveProject(dateStr);
    const victim = this.replacedTabCandidate();
    const own = this.settings.dailyDir();
    const shown = this.vault.dailyFolders(own);
    const folders = shown.length > 0 ? shown : [{ vaultId: null, dir: own }];
    // Prefer the nested layout; fall back to a pre-existing flat file.
    const places = folders.flatMap(({ vaultId, dir }) => [dailyPathFor(dateStr, dir), `${dir}/${dateStr}.md`].map((path) => ({ vaultId, path })));

    this.store.isLoading.set(true);
    this.store.error.set(null);
    try {
      for (const { vaultId, path } of places) {
        // It may be open already, also as a draft nobody saved yet.
        const key = docKey(vaultId, path);
        if (this.store.has(key)) {
          this.panes.open(key);
          return;
        }
        const existing = await this.tryReadDaily(path, vaultId);
        if (existing) {
          this.store.add({
            ...this.makeDoc(existing.path, vaultId, existing.content, existing.modifiedMs, true),
            ...(existing.otherEncoding === true ? { otherEncoding: true } : {}),
          });
          this.closeReplacedTab(victim);
          return;
        }
      }
      // None anywhere: an unsaved draft where a new one goes.
      const template = await this.api.buildDailyNoteContent(dateStr);
      const draft = this.makeDoc(places[0]!.path, places[0]!.vaultId, template, 0, false);
      beforeDraft(draft.key, draft.bufferContent);
      this.store.add(draft);
      this.closeReplacedTab(victim);
    } catch (err) {
      this.store.fail(err);
    } finally {
      this.store.isLoading.set(false);
    }
  }

  /**
   * Registers a tab of a registered (plugin or core) doc kind
   * (`DocKindRegistry`). The kind's owner mints the key (`browser://<n>`
   * for browser tabs) and owns everything behind it -- the view, the
   * chrome state, the favicon/status slots; the base only tracks the tab's
   * existence and its display name. No buffer, never dirty, never saved.
   * `split` (SDK 1.35) opens the tab as a neighbour of the active document (see
   * {@link openFile}); an already-open key reveals, beside the anchor from two columns on.
   * `beside` (SDK 1.37) anchors the landing on an open tab's pane (see
   * {@link openFile}): its pane is focused before the tab is added.
   * `behind` (SDK 1.246): what is in front stays there with the caret; over an empty area the tab is in front.
   */
  addPluginDoc(kind: string, key: string, name: string, opts: { split?: DocSplit; beside?: string; behind?: boolean; file?: { vaultId: string; path: string } } = {}): void {
    this.focusAnchor(opts.beside);
    const stays = this.activeToKeep(opts.split);
    if (this.store.has(key)) {
      this.reveal(key, stays);
      return;
    }
    const front = opts.behind === true ? this.store.activeKey() : null;
    this.land(stays);
    this.store.add(pluginDoc(kind, key, name, opts.file));
    this.keepActive(stays);
    if (front !== null) {
      this.panes.open(front);
    }
  }

  /**
   * Focuses the pane of the `beside` anchor (SDK 1.37): an open tab's
   * path identity -- a vault-relative path or a contributed key like
   * `thread://ticket`, resolved like `documents.get`. Everything the
   * caller does next (the victim pick, a plain add, a split) then lands
   * relative to that pane. An anchor that is not open is a no-op: the
   * focused pane stays, exactly as before the option existed.
   */
  private focusAnchor(beside: string | undefined): void {
    if (beside === undefined) {
      return;
    }
    const anchor = this.store.resolveDoc(beside);
    const paneId = anchor === null ? null : this.panes.paneIdFor(anchor.key);
    if (paneId !== null) {
      this.panes.focus(paneId);
    }
  }

  /** What a `split` open stays beside: the caret's entry, when the caret is on the band, and the columns in view. */
  private activeToKeep(split: DocSplit | undefined, asked = false): BesideAnchor | null {
    const paneId = this.panes.focusedId();
    if (split === undefined || this.panes.regionOf(paneId) !== 'center') {
      return null;
    }
    return { paneId, shown: this.pager.count(), asked, right: this.pager.besideOf(paneId, 'right')?.activeId() ?? null };
  }

  /** A new document is about to be added: with an area to the right the caret goes there first. */
  private land(anchor: BesideAnchor | null): void {
    if (anchor?.right != null) {
      this.panes.focus(anchor.right);
    }
  }

  /**
   * After a `split` open's add: the band goes back to the anchor when the aperture shows two columns or more,
   * so the new tab is its neighbour with the caret; with one column the new document stays the active one.
   * Asked for by him, a tab that did enter beside gets its column first.
   */
  private keepActive(anchor: BesideAnchor | null): void {
    if (anchor === null || anchor.right !== null) {
      return;
    }
    if (anchor.asked && this.panes.focusedId() !== anchor.paneId) {
      this.pager.openBeside(anchor.shown);
    }
    if (this.pager.count() >= 2) {
      this.panes.setActive(anchor.paneId);
    }
  }

  /**
   * An open tab is revealed, in another area where it stands. When he asked for it beside, a band tab out of view first gets one column more.
   * After a `split` open (`anchor`), from two columns on it moves to stand right after the anchor, which stays active, the caret in it
   * (req-890); else it is pulled to the middle as always.
   */
  private reveal(key: string, anchor: BesideAnchor | null): void {
    const target = this.panes.paneIdFor(key);
    const beside = anchor?.asked === true && target !== null && target !== anchor.paneId;
    const together = anchor !== null && target !== null && this.panes.areaOf(target)?.id === this.panes.areaOf(anchor.paneId)?.id;
    if (beside && together && !this.panes.inView(target)) {
      this.pager.openBeside(anchor.shown);
    }
    if (anchor !== null && together && this.pager.count() >= 2) {
      this.panes.openAfter(anchor.paneId, key);
    } else {
      this.panes.open(key);
    }
  }

  /** Pins / unpins a tab; a no-op for a key that is not open. */
  togglePin(key: string): void {
    const doc = this.store.docFor(key);
    // An external tab is permanently pinned (ADR-0054).
    if (doc !== null && doc.external !== true) {
      this.store.patch(key, { pinned: doc.pinned !== true });
    }
  }

  /** Session restore: re-applies a persisted pin. */
  setPinned(key: string, pinned: boolean): void {
    if (this.store.has(key)) {
      this.store.patch(key, { pinned });
    }
  }

  /**
   * The tab opening another file may replace: the focused pane's active
   * tab if it qualifies (see `isReplaceable`), else -- when the active tab
   * is **pinned** -- the docked pane's rightmost tab that does, or on the band the
   * right neighbour, then the left one. A pinned tab stays
   * (the user asked for it to stay) and hands the replacement to an
   * unpinned neighbour, so browsing from a pinned reference note reuses
   * the "preview" slot rather than piling up tabs. A dirty or plugin
   * *active* tab does not delegate: the new file opens alongside, as
   * before. `null` when nothing is focused or nothing qualifies -- and
   * always with Settings -> Appearance -> Tabs on *A new tab* (req-627).
   */
  private replacedTabCandidate(): string | null {
    if (this.settings.openDocuments() === 'new-tab') {
      return null;
    }
    const pane = this.panes.focusedPane();
    const active = this.store.docFor(pane?.active ?? null);
    if (pane === null || active === null) {
      return null;
    }
    if (active.pinned !== true) {
      return isReplaceable(active) ? active.key : null;
    }
    for (const key of [...pane.tabs].reverse()) {
      const doc = this.store.docFor(key);
      if (doc !== null && isReplaceable(doc)) {
        return key;
      }
    }
    return this.neighbourCandidate();
  }

  /**
   * A pinned document is never replaced; a band pane holds one tab, so the unpinned clean one the
   * replacement goes to is on the band beside it: the right neighbour, else the left one (req-768).
   */
  private neighbourCandidate(): string | null {
    const at = this.panes.ringFocus();
    if (at < 0) {
      return null;
    }
    const band = this.panes.band();
    for (const neighbour of [band[at + 1], band[at - 1]]) {
      const doc = this.store.docFor(neighbour === undefined ? null : (this.panes.pane(neighbour)?.active ?? null));
      if (doc !== null && isReplaceable(doc)) {
        return doc.key;
      }
    }
    return null;
  }

  /**
   * Closes the tab captured by {@link replacedTabCandidate} -- after the
   * new file is safely open. Re-checks cleanliness: if the buffer turned
   * dirty while the read was in flight (the user typed into it), the tab
   * stays, per the same rule that never closes a dirty tab.
   */
  private closeReplacedTab(victim: string | null): void {
    const doc = this.store.docFor(victim);
    if (doc !== null && isReplaceable(doc)) {
      if (this.panes.viewsHolding(doc.key).length > 1) {
        this.panes.closeInActiveView(doc.key); // another view still shows it
        return;
      }
      this.store.remove(doc.key);
    }
  }

  private makeDoc(
    relativePath: string,
    vaultId: string | null,
    rawContent: string,
    modifiedMs: number,
    existsOnDisk: boolean,
    askOnSave = false,
  ): OpenDoc {
    return textDoc(
      relativePath,
      vaultId,
      rawContent,
      modifiedMs,
      existsOnDisk,
      this.prefs.defaultMode(),
      askOnSave,
    );
  }

  private async tryReadDaily(
    path: string,
    vaultId: string | null,
  ): Promise<(VaultFileContent & { path: string }) | null> {
    const found = await this.api!.readVaultFileIfPresent(path, vaultId ?? undefined);
    return found === null ? null : { ...found, path };
  }
}
