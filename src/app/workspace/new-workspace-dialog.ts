import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, signal, untracked } from '@angular/core';
import type { WorkspaceFolderInfo } from '../../../shared/ipc-api';
import { joinFolder, locationFor } from '../../../shared/workspace-location';
import { EmojiPickerService } from '../emoji-picker/emoji-picker.service';
import { Icon, type IconName } from '../icons/icon';
import { I18nPipe, I18nService } from '../i18n';
import { ModalFocusDirective } from '../services/modal-focus.directive';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import {
  baseNameOf,
  branchSourceOf,
  hasBranchField,
  insideName,
  isListed,
  nameFromUrl,
  newRow,
  parentOf,
  requestOf,
  rowName,
  rowsValid,
  shortUrl,
  takenFolders,
  urlStateOf,
  withUrl,
  type RepoRow,
} from './new-workspace-repos';
import { WorkspaceService } from './workspace.service';

export { nameFromUrl, urlStateOf, type UrlState } from './new-workspace-repos';

/** One line of the layout preview under the list. */
interface TreeLine {
  readonly icon: IconName;
  readonly name: string;
  /** Catalog key and its values for the quiet text after the name. */
  readonly key: string;
  readonly values?: Record<string, string>;
  readonly inside: boolean;
}

/**
 * New workspace… (ADR-0116; req-508b, req-535, req-644b board option A): one 420 px
 * dialog in two parts. On top the workspace — Name with its icon, the Workspace folder (defaults
 * to `<New workspaces in>/<Name>`, Change… picks a parent or an existing folder), About. Below
 * *Folders* (req-703): an open *Clone from URL* field, and a row for each folder — a clone, or a
 * folder linked where it is, each with its *Read only* switch — plus a quiet preview of what goes
 * where. Drey sees by itself whether a folder is a Git repository; the crew builds only in
 * writable ones.
 * *Create workspace* first checks every URL (`git ls-remote`, the error stays on its row).
 */
@Component({
  selector: 'app-new-workspace-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalFocusDirective, Icon, I18nPipe, OverlayGuardDirective],
  templateUrl: './new-workspace-dialog.html',
  styleUrl: './new-workspace-dialog.css',
})
export class NewWorkspaceDialog {
  protected readonly ws = inject(WorkspaceService);
  private readonly i18n = inject(I18nService);
  private readonly emoji = inject(EmojiPickerService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly name = signal('');
  protected readonly icon = signal('');
  protected readonly about = signal('');
  protected readonly rows = signal<readonly RepoRow[]>([newRow('clone', { open: true })]);
  protected readonly checking = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly addMenu = signal(false);
  protected readonly locationMenu = signal(false);
  /** The parent folder Choose location… picked; null: *New workspaces in*. */
  protected readonly parent = signal<string | null>(null);
  /** The folder Use existing folder… picked; set means the workspace folder is taken as it is. */
  protected readonly existingFolder = signal<string | null>(null);
  protected readonly folderInfo = signal<WorkspaceFolderInfo | null>(null);
  /** Folders of rows inside an existing workspace folder that are already there and not empty. */
  private readonly occupied = signal<ReadonlySet<string>>(new Set());
  /** The name was filled from a URL or a folder, so a later one may fill it again. */
  private nameAuto = false;
  private inspectTimer: ReturnType<typeof setTimeout> | null = null;
  private inspected: Promise<void> = Promise.resolve();
  private rowsInspected: Promise<void> = Promise.resolve();
  private settleInspect: () => void = () => undefined;

  protected readonly useExisting = computed(() => this.existingFolder() !== null);

  protected readonly location = computed(() => {
    const existing = this.existingFolder();
    if (existing !== null) {
      return existing;
    }
    const parent = this.parent() ?? this.ws.state().newWorkspacesIn;
    const name = this.name().trim();
    return name === '' ? joinFolder(parent, '') : locationFor(parent, name);
  });

  /** The workspace an existing folder already holds: shown greyed, opened instead of made. */
  protected readonly held = computed(() => (this.useExisting() ? (this.folderInfo()?.workspace ?? null) : null));
  protected readonly notEmpty = computed(() => {
    const info = this.folderInfo();
    return !this.useExisting() && this.name().trim() !== '' && info !== null && info.exists && !info.empty;
  });
  protected readonly missing = computed(() => this.useExisting() && this.folderInfo()?.exists === false);

  protected readonly taken = computed(() => takenFolders(this.rows()));
  /** The rows the list draws as rows (resolved); an open clone field is drawn as a field. */
  protected readonly listed = computed(() => this.rows().filter((r) => !(r.kind === 'clone' && r.open)));

  /** The layout preview: the workspace folder, what lands inside it, what is linked from elsewhere. */
  protected readonly tree = computed<readonly TreeLine[]>(() => {
    const rows = this.rows().filter((r) => isListed(r) && !(r.kind === 'clone' && r.open));
    if (rows.length === 0) {
      return [];
    }
    const inside = rows
      .filter((r) => r.kind === 'clone')
      .map((r): TreeLine => ({ icon: 'git-branch', name: rowName(r), key: 'workspace.repos.tree_cloned', inside: true }));
    const linked = rows
      .filter((r) => r.kind === 'folder')
      .map((r): TreeLine => ({ icon: r.readOnly ? 'lock' : 'link', name: rowName(r), key: 'workspace.repos.tree_linked', values: { folder: parentOf(r.path) }, inside: false }));
    const root: TreeLine = { icon: 'folder', name: baseNameOf(this.location()) || this.name().trim(), key: 'workspace.repos.tree_notes', inside: false };
    return [root, ...inside, ...linked];
  });

  protected readonly canCreate = computed(() => {
    if (this.checking()) {
      return false;
    }
    if (this.held() !== null) {
      return true;
    }
    if (this.name().trim() === '' || this.notEmpty() || this.missing() || this.occupied().size > 0) {
      return false;
    }
    return rowsValid(this.rows());
  });

  /** The Branch field's choices per clone URL or linked folder (req-645), read once per source. */
  protected readonly branchesBy = signal<Readonly<Record<string, readonly string[]>>>({});

  constructor() {
    effect(() => {
      // Add workspace… found no workspace in its folder: the dialog opens on that folder (req-771).
      const folder = this.ws.creatingFolder();
      if (folder !== null && this.ws.creating()) {
        untracked(() => {
          this.takeExisting(folder);
          this.ws.creatingFolder.set(null);
        });
      }
    });
    effect(() => {
      if (this.ws.creating()) {
        this.focusLater('#ws-name');
      }
    });
    effect(() => this.inspect(this.location(), this.ws.creating()));
    effect(() => this.inspectRows(this.useExisting() ? this.location() : null, this.rows()));
    effect(() => this.loadBranches(this.listed()));
  }

  protected hasBranchField(row: RepoRow): boolean {
    return hasBranchField(row);
  }

  /** A row's Branch choices: a linked repository's branches (its current one first), a clone's remote branches. */
  protected branchesOf(row: RepoRow): readonly string[] {
    return this.branchesBy()[branchSourceOf(row)] ?? [];
  }

  protected onBranch(row: RepoRow, value: string): void {
    this.update(row.id, (r) => ({ ...r, branch: value }));
  }

  private loadBranches(rows: readonly RepoRow[]): void {
    const known = untracked(() => this.branchesBy());
    for (const row of rows.filter(hasBranchField)) {
      const source = branchSourceOf(row);
      if (source !== '' && known[source] === undefined) {
        void this.ws.branches(source).then((branches) => this.branchesBy.update((all) => ({ ...all, [source]: branches })));
      }
    }
  }

  protected urlState(row: RepoRow): ReturnType<typeof urlStateOf> {
    return urlStateOf(row.url);
  }

  /** The hint under a good URL: the folder it lands in, inside the workspace folder. */
  protected clonesInto(row: RepoRow): string {
    return insideName(this.location(), row.folder.trim() || nameFromUrl(row.url));
  }

  protected rowName(row: RepoRow): string {
    return rowName(row) || this.i18n.t('workspace.repos.new_name');
  }

  protected shortUrl(row: RepoRow): string {
    return shortUrl(row.url);
  }

  /** A clone or new row's folder that cannot be used: wanted twice, or already there and not empty. */
  protected folderProblem(row: RepoRow): 'taken' | 'not_empty' | null {
    const key = row.folder.trim().toLowerCase();
    if (key !== '' && this.taken().has(key)) {
      return 'taken';
    }
    return this.occupied().has(key) ? 'not_empty' : null;
  }

  protected onName(value: string): void {
    this.name.set(value);
    this.nameAuto = false;
  }

  protected onUrl(row: RepoRow, value: string): void {
    this.update(row.id, (r) => withUrl(r, value));
    const first = this.rows().find((r) => r.kind === 'clone');
    if (first?.id === row.id && (this.name().trim() === '' || this.nameAuto)) {
      this.name.set(nameFromUrl(value));
      this.nameAuto = true;
    }
  }

  /** Leaving a clone field with a Git URL in it resolves it into a row. */
  protected onUrlBlur(row: RepoRow): void {
    const current = this.rows().find((r) => r.id === row.id);
    if (current !== undefined && urlStateOf(current.url) === 'ok' && current.remoteError === null) {
      this.update(row.id, (r) => ({ ...r, open: false }));
    }
  }

  protected onFolder(row: RepoRow, value: string): void {
    this.update(row.id, (r) => ({ ...r, folder: value, folderEdited: true }));
  }

  protected removeRow(row: RepoRow): void {
    this.rows.update((list) => list.filter((r) => r.id !== row.id));
  }

  protected pickIcon(event: MouseEvent): void {
    this.emoji.openFor(event.currentTarget as HTMLElement, (glyph) => this.icon.set(glyph));
  }

  protected toggleAddMenu(): void {
    this.locationMenu.set(false);
    this.addMenu.update((open) => !open);
  }

  protected toggleLocationMenu(): void {
    this.addMenu.set(false);
    this.locationMenu.update((open) => !open);
  }

  /** Choose location…: the parent folder; the workspace's own folder keeps following the name. */
  protected async chooseLocation(): Promise<void> {
    this.locationMenu.set(false);
    const folder = await this.ws.pickFolder(this.i18n.t('workspace.location.choose_title'));
    if (folder !== null) {
      this.parent.set(folder);
      this.existingFolder.set(null);
    }
  }

  /** Use existing folder…: taken as it is; an empty or folder-filled name takes the folder's. */
  protected async chooseExisting(): Promise<void> {
    this.locationMenu.set(false);
    const folder = await this.ws.pickFolder(this.i18n.t('workspace.location.existing_title'));
    if (folder !== null) {
      this.takeExisting(folder);
    }
  }

  protected useAsExisting(): void {
    this.takeExisting(this.location());
  }

  /** Clone from URL…: focuses the open, empty clone field, or opens a new one. */
  protected cloneFromUrl(): void {
    this.addMenu.set(false);
    const empty = this.rows().find((r) => r.kind === 'clone' && r.open && r.url.trim() === '');
    const target = empty ?? newRow('clone', { open: true });
    if (empty === undefined) {
      this.rows.update((list) => [...list, target]);
    }
    this.focusLater(`[data-repo="${target.id}"] [data-field="url"]`);
  }

  /** Add folder…: linked where it is; its *Read only* switch is on the row (req-703). */
  protected async addFolder(): Promise<void> {
    this.addMenu.set(false);
    const folder = await this.ws.pickFolder(this.i18n.t('workspace.add_folder_title'));
    if (folder !== null) {
      this.rows.update((list) => [...list, newRow('folder', { path: folder })]);
    }
  }

  protected toggleReadOnly(row: RepoRow): void {
    this.update(row.id, (r) => ({ ...r, readOnly: !r.readOnly, branch: '' }));
  }

  /** Escape closes an open menu first, then the dialog. */
  protected onEscape(event: Event): void {
    event.stopPropagation();
    if (this.addMenu() || this.locationMenu()) {
      this.addMenu.set(false);
      this.locationMenu.set(false);
      return;
    }
    this.cancel();
  }

  /** Enter in a one-line field, Ctrl+Enter in About: the primary button. */
  protected onSubmitKey(event: Event): void {
    event.preventDefault();
    void this.create();
  }

  protected async create(): Promise<void> {
    if (!this.canCreate()) {
      return;
    }
    this.error.set(null);
    if (this.held() !== null) {
      await this.finish(this.ws.openFolder(this.location()));
      return;
    }
    if (!(await this.checkRemotes())) {
      return;
    }
    await this.finish(
      this.ws.create({
        name: this.name().trim(),
        ...(this.icon() !== '' ? { icon: this.icon() } : {}),
        ...(this.about().trim() !== '' ? { purpose: this.about().trim() } : {}),
        mainFolder: this.location(),
        ...(this.useExisting() ? { existingFolder: true } : {}),
        ...requestOf(this.rows()),
      }),
    );
  }

  protected cancel(): void {
    if (this.checking()) {
      this.ws.cancelCheck();
    }
    this.reset();
  }

  /** Settles once the pending folder check is in; specs await it before they read the folder's state. */
  idle(): Promise<void> {
    return Promise.all([this.inspected, this.rowsInspected]).then(() => undefined);
  }

  /** `git ls-remote` on every clone URL, one after the other; a refusal reopens its row with git's line. */
  private async checkRemotes(): Promise<boolean> {
    for (const row of this.rows().filter((r) => r.kind === 'clone' && isListed(r))) {
      this.checking.set(true);
      const check = await this.ws.checkRemote(row.url.trim());
      this.checking.set(false);
      if (!check.ok) {
        this.update(row.id, (r) => ({ ...r, open: true, remoteError: check.detail }));
        return false;
      }
    }
    return true;
  }

  private update(id: number, change: (row: RepoRow) => RepoRow): void {
    this.rows.update((list) => list.map((r) => (r.id === id ? change(r) : r)));
  }

  private focusLater(selector: string): void {
    setTimeout(() => this.host.nativeElement.querySelector<HTMLInputElement>(selector)?.focus());
  }

  private takeExisting(folder: string): void {
    this.existingFolder.set(folder);
    if (this.name().trim() === '' || this.nameAuto) {
      this.name.set(baseNameOf(folder));
      this.nameAuto = true;
    }
  }

  private async finish(pending: Promise<{ ok: true; id: string } | { ok: false; error: string }>): Promise<void> {
    const result = await pending;
    if (result.ok) {
      this.reset();
      await this.ws.switchTo(result.id, true);
    } else {
      this.error.set(result.error);
    }
  }

  /** Reads what the workspace folder is (exists, empty, holds a workspace) a moment after it changes. */
  private inspect(folder: string, open: boolean): void {
    if (this.inspectTimer !== null) {
      clearTimeout(this.inspectTimer);
      this.inspectTimer = null;
    }
    this.settleInspect();
    this.folderInfo.set(null);
    if (!open || folder === '' || /[\\/]$/.test(folder)) {
      return;
    }
    this.inspected = new Promise((resolve) => {
      this.settleInspect = resolve;
      this.inspectTimer = setTimeout(() => {
        this.inspectTimer = null;
        void this.ws
          .inspectFolder(folder)
          .then((info) => {
            if (this.location() === folder) {
              this.folderInfo.set(info);
            }
          })
          .finally(() => resolve());
      }, 150);
    });
  }

  /**
   * Inside an existing workspace folder a row's folder may already be there: each clone or new
   * row's folder is read, and one that exists and is not empty blocks Create on its row. A new
   * workspace folder is missing or empty, so nothing inside it can be in the way.
   */
  private inspectRows(location: string | null, rows: readonly RepoRow[]): void {
    const wanted = location === null ? [] : rows.filter((r) => r.kind === 'clone' && isListed(r) && r.folder.trim() !== '').map((r) => r.folder.trim());
    if (location === null || wanted.length === 0) {
      if (untracked(() => this.occupied().size) > 0) {
        this.occupied.set(new Set());
      }
      return;
    }
    this.rowsInspected = Promise.all(wanted.map((f) => this.ws.inspectFolder(joinFolder(location, f)).then((info) => (info.exists && !info.empty ? f.toLowerCase() : null)))).then((found) => {
      if (this.location() === location) {
        this.occupied.set(new Set(found.filter((f): f is string => f !== null)));
      }
    });
  }

  private reset(): void {
    this.ws.creating.set(false);
    this.ws.creatingFolder.set(null);
    this.name.set('');
    this.icon.set('');
    this.about.set('');
    this.rows.set([newRow('clone', { open: true })]);
    this.checking.set(false);
    this.error.set(null);
    this.addMenu.set(false);
    this.locationMenu.set(false);
    this.parent.set(null);
    this.existingFolder.set(null);
    this.folderInfo.set(null);
    this.occupied.set(new Set());
    this.nameAuto = false;
  }
}
