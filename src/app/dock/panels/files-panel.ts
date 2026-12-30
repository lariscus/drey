import { State } from '../../states';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { EditorService, docKey } from '../../services/editor.service';
import { FileDecorationService, RowDecoration } from '../../services/file-decoration.service';
import { FilesCommandsService } from '../../services/files-commands.service';
import { FilesRootItemsService } from '../../services/files-root-items.service';
import { PanelClipEntry, VaultService } from '../../vault';
import { WorkspaceService, WorkspaceSwitcher } from '../../workspace';
import { SettingsTabService } from '../../settings/settings-tab.service';
import { WidgetRegistryService } from '../widget-registry.service';
import { VaultFileEntry, VaultStatus, type WorkspaceSourceView } from '../../../../shared/ipc-api';
import type { FilesContextMenuItem, FilesRootItem } from '../../../../shared/plugin-api/renderer';
import { I18nPipe, I18nService } from '../../i18n';
import { Icon } from '../../icons/icon';
import { MenuFitDirective } from '../menu-fit';
import { PanelHeaderActions, headerTitleOf } from '../panel-header-actions';
import type { PanelHeaderMenuEntry } from '../widget-registry.service';
import { FileOperationsService } from './file-operations.service';
import { LinkUpdateService } from '../../link-update';
import { FilesTreeState, PROJECT_SECTION } from './files-tree-state';
import { FolderPrivacyService, type PrivacyAction } from './folder-privacy.service';
import {
  SelectionModifiers,
  TreeTarget,
  VisibleNode,
  absolutePath,
  canDropOnEntry,
  canDropOnVault,
  destinationDir,
  keyOf,
  parentDir,
} from './files-tree';
import { OverlayGuardDirective } from '../../services/overlay-guard.directive';

/** Anchor + target for the file-tree right-click menu. */
interface TreeMenu {
  x: number;
  y: number;
  /** The vault the menu acts in. */
  vaultId: string;
  /** Vault-relative folder a new entry lands in; '' means the vault root. */
  dir: string;
  /** The entry the menu was opened on, if any -- the "Delete" target. */
  entry: VaultFileEntry | null;
  /** Plugin-contributed rows for this open (SDK 1.32), computed at open. */
  pluginItems: readonly FilesContextMenuItem[];
  /** *Mark private* / *Unmark private* for a folder of a workspace; null offers neither. */
  privacy: PrivacyAction | null;
  /** *Mark* / *Unmark as text from others*, the same way. */
  foreign: PrivacyAction | null;
}

/** Anchor + target for a vault row's right-click menu. */
interface VaultMenu {
  x: number;
  y: number;
  vault: VaultStatus;
  /** Plugin-contributed rows for this open (SDK 1.32), computed at open. */
  pluginItems: readonly FilesContextMenuItem[];
}

/** An in-progress "new file" / "new folder" with its inline name input showing. */
interface PendingCreate {
  kind: 'file' | 'directory';
  vaultId: string;
  dir: string;
}

/** An in-progress rename: the entry and the name currently in the inline input. */
interface PendingRename {
  vaultId: string;
  entry: VaultFileEntry;
}

/** An in-progress vault display-name rename. */
interface PendingVaultRename {
  vaultId: string;
}

/**
 * "Files" dock panel: every registered vault's section stacked in one tree
 * (ADR-0051) -- a vault header row (name, active marker, section chevron)
 * per registration, each expandable into its documents, plus an
 * "Add vault …" affordance. Vault management lives in the vault row's
 * context menu: Set active / Rename / Add vault / Open in File Explorer /
 * Remove.
 *
 * The component is the input half only: pointer, keyboard and drag events,
 * the two context menus and the inline name inputs. What is visible and
 * selected lives in `FilesTreeState` (over the pure `files-tree.ts`), what
 * happens to the files in `FileOperationsService`; the tree reloads come
 * from `VaultService`.
 *
 * Every row identity is the composite `vaultId::relativePath` (the same
 * format as an open tab's key), so the same relative path in two vaults is
 * two independent rows. Drag & drop moves entries within a vault (req-23)
 * and -- since ADR-0051 -- across vaults too: a drop on another vault's
 * rows or header moves the entry there.
 */
@Component({
  selector: 'app-files-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, Icon, PanelHeaderActions, I18nPipe, State, MenuFitDirective, OverlayGuardDirective, WorkspaceSwitcher],
  providers: [FilesTreeState],
  templateUrl: './files-panel.html',
  styleUrl: './files-panel.css',
  host: { '[attr.data-area-entry]': '""', '(drey-area-enter)': 'onAreaEnter($event)' },
})
export class FilesPanel {
  protected readonly vault = inject(VaultService);
  /** The workspaces (ADR-0116, req-494): the head's name, the roots' kinds, Locate…. */
  protected readonly ws = inject(WorkspaceService);
  private readonly widgets = inject(WidgetRegistryService);
  private readonly settingsTab = inject(SettingsTabService);
  protected readonly editor = inject(EditorService);
  private readonly tree = inject(FilesTreeState);
  private readonly operations = inject(FileOperationsService);
  /** req-792: the quiet line of a rename that checks or rewrites links. */
  protected readonly linkUpdate = inject(LinkUpdateService);
  private readonly decorations = inject(FileDecorationService);
  protected readonly privacy = inject(FolderPrivacyService);
  private readonly pluginMenuItems = inject(FilesCommandsService);
  protected readonly rootItems = inject(FilesRootItemsService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected readonly titleId = headerTitleOf('files');
  protected readonly collapsedVaults = this.tree.collapsedVaults;
  protected readonly selected = this.tree.selected;
  protected readonly selection = this.tree.selection;
  protected readonly notesNodes = this.tree.notesNodes;
  protected readonly projectNodes = this.tree.projectNodes;
  protected readonly allFoldersExpanded = this.tree.allFoldersExpanded;
  private readonly i18n = inject(I18nService);

  /**
   * The workspace's main folder when it is drawn without a root row
   * (req-605, board files-roots.html option B): its tree hangs under the
   * panel head. Null on plain vaults.
   */
  protected readonly headlessVault = computed<VaultStatus | null>(() => {
    const id = this.tree.headlessVaultId();
    return id === null ? null : (this.vault.vaults().find((v) => v.id === id) ?? null);
  });

  /** The notes folder that stands on top (ADR-0149); null when none is chosen, and *Files* is the project alone. */
  protected readonly notesVault = computed<VaultStatus | null>(() => this.vault.vaults().find((v) => v.id === this.tree.notesVaultId()) ?? null);
  protected readonly projectFolded = computed<boolean>(() => this.notesVault() !== null && this.collapsedVaults().has(PROJECT_SECTION));

  protected readonly vaultMenu = signal<VaultMenu | null>(null);
  protected readonly menu = signal<TreeMenu | null>(null);
  protected readonly creating = signal<PendingCreate | null>(null);
  protected readonly renaming = signal<PendingRename | null>(null);
  protected readonly renamingVault = signal<PendingVaultRename | null>(null);

  /** The display name shown in the inline vault-rename input. */
  protected renamingVaultName(): string {
    const pending = this.renamingVault();
    return pending ? (this.vault.vaults().find((v) => v.id === pending.vaultId)?.name ?? '') : '';
  }

  /**
   * The tree entry being dragged (req-23 + ADR-0051): folders cannot carry
   * the editor-drop's `application/x-drey-vault-path` (a pane would try to
   * open a folder as a tab), so the drop target reads the dragged entry
   * from here instead of `dataTransfer`. Files set it too -- the same
   * gesture still drags into the editor via the dataTransfer types.
   */
  protected readonly dragEntry = signal<TreeTarget | null>(null);

  /** The row currently showing the drop highlight (its composite key). */
  protected readonly dropHover = signal<string | null>(null);

  private readonly createInput = viewChild<ElementRef<HTMLInputElement>>('createInput');
  private readonly renameInput = viewChild<ElementRef<HTMLInputElement>>('renameInput');
  private readonly vaultRenameInput = viewChild<ElementRef<HTMLInputElement>>('vaultRenameInput');

  constructor() {
    // The head names the active workspace (board workspace.html, cell 2); beside a notes folder its own head does.
    effect(() => this.widgets.setTitle('files', this.notesVault() === null ? (this.ws.active()?.name ?? null) : null));
    // Without a root row the main folder's menu moves onto the head (req-605).
    effect(() => {
      const main = this.headlessVault();
      this.widgets.setHeaderMenu('files', main === null || this.notesVault() !== null ? null : this.mainFolderEntries(main.id));
    });
    // The head names the main folder: a drop on it is a drop on its top level (req-772).
    this.widgets.setHeaderDrop('files', {
      hover: this.tailHover,
      over: (event) => this.onHeadDragOver(event),
      leave: () => this.dropHover.set(null),
      drop: (event) => this.onHeadDrop(event),
    });
    inject(DestroyRef).onDestroy(() => {
      this.widgets.setHeaderMenu('files', null);
      this.widgets.setHeaderDrop('files', null);
    });
    this.tree.onCursorMoved(() => this.followFocus());
    // Reveal the active file: folders start collapsed, so a tab opened from
    // search, a chat link or the calendar must expand its ancestor chain
    // (and unfold the vault section) -- otherwise the row is invisible and
    // the tree looks like it "did nothing".
    effect(() => {
      const key = this.editor.activePath();
      if (key) {
        this.tree.revealDoc(key);
      }
    });
    effect(() => {
      if (this.creating()) {
        setTimeout(() => this.createInput()?.nativeElement.focus(), 0);
      }
    });
    effect(() => {
      if (this.renaming()) {
        setTimeout(() => {
          const el = this.renameInput()?.nativeElement;
          el?.focus();
          // Pre-select the name stem so a full retype is one keystroke, but
          // the extension stays put for a quick tweak.
          const dot = el?.value.lastIndexOf('.') ?? -1;
          el?.setSelectionRange(0, dot > 0 ? dot : (el?.value.length ?? 0));
        }, 0);
      }
    });
    effect(() => {
      if (this.renamingVault()) {
        setTimeout(() => this.vaultRenameInput()?.nativeElement.select(), 0);
      }
    });
  }

  /** The main folder's menu on the panel head: the entries its root row carried (req-605). */
  private mainFolderEntries(vaultId: string): PanelHeaderMenuEntry[] {
    return [
      { label: this.i18n.t('files.new_file'), run: () => this.beginCreate('file', vaultId, '') },
      { label: this.i18n.t('files.new_folder'), run: () => this.beginCreate('directory', vaultId, '') },
      { label: this.i18n.t('files.main.reveal'), separated: true, run: () => void this.onRevealVault(vaultId) },
      { label: this.i18n.t('files.main.refresh'), run: () => this.onRefreshFromMenu() },
      { label: this.i18n.t('files.notes.choose'), separated: true, run: () => void this.onChooseNotes() },
      { label: this.i18n.t('workspace.manage'), run: () => this.onWorkspaceSettings() },
    ];
  }

  /**
   * The vault the empty area of the tree stands for: the workspace's main
   * folder, on plain vaults the active one. Null without a vault.
   */
  private areaTarget(): VaultStatus | null {
    const shown = this.vault.vaults();
    const mainId = this.ws.active()?.sources.find((s) => s.kind === 'main')?.vaultId ?? null;
    return shown.find((v) => v.id === mainId) ?? shown.find((v) => v.active) ?? shown[0] ?? null;
  }

  /** A right-click on the empty area of the tree opens the top-level menu of the main folder (req-683). */
  protected onTreeAreaMenu(event: MouseEvent): void {
    const target = this.areaTarget();
    if (target !== null && event.target === event.currentTarget) {
      this.openTreeMenu(event, target.id);
    }
  }

  /** The empty area of the tree takes a drop into the main folder's top level (req-605, req-683). */
  protected onTreeAreaDragOver(event: DragEvent): void {
    const target = this.areaTarget();
    if (target !== null && event.target === event.currentTarget) {
      this.onVaultRowDragOver(event, target);
    }
  }

  /** Only without a root row: a plain vault's own header row is the target there, and beside a notes folder the project's head. */
  private headTarget(): VaultStatus | null {
    return this.notesVault() === null ? this.headlessVault() : null;
  }

  protected onHeadDragOver(event: DragEvent): void {
    const main = this.headTarget();
    if (main !== null) {
      this.onVaultRowDragOver(event, main);
    }
  }

  protected onHeadDrop(event: DragEvent): void {
    const main = this.headTarget();
    if (main !== null) {
      this.onVaultRowDrop(event, main);
    }
  }

  protected onTreeAreaDragLeave(): void {
    const id = this.areaTarget()?.id;
    if (id !== undefined && this.dropHover() === id) {
      this.dropHover.set(null);
    }
  }

  /**
   * The strip under the tree that is always there (req-772): a full tree has
   * no empty area, and under a workspace the main folder has no row, so
   * without it a long tree left nothing to drop on at the top level. It
   * takes the highlight a folder row shows when the main folder has no row.
   */
  protected readonly tailHover = computed<boolean>(() => {
    const main = this.headlessVault();
    return main !== null && this.dropHover() === main.id;
  });

  protected onTreeAreaDrop(event: DragEvent): void {
    const target = this.areaTarget();
    if (target !== null && event.target === event.currentTarget) {
      this.onVaultRowDrop(event, target);
    }
  }

  /** A new entry in the main folder's top level: its input row heads the tree (req-605). */
  protected readonly creatingAtTop = computed<boolean>(() => {
    const pending = this.creating();
    return pending !== null && pending.dir === '' && pending.vaultId === this.headlessVault()?.id;
  });

  /** True for the row whose name is being edited in place. */
  protected isRenaming(vaultId: string, entry: VaultFileEntry): boolean {
    const pending = this.renaming();
    return (
      pending !== null &&
      pending.vaultId === vaultId &&
      pending.entry.relativePath === entry.relativePath
    );
  }

  /**
   * Where the in-place "new file / new folder" row goes: directly under
   * the row of its target -- the folder it is created in, or the vault
   * header for the vault root. Returns the new row's depth + 1 (so the
   * template's `@if` stays truthy at depth 0), or 0 for every other row.
   */
  protected createDepth(node: VisibleNode): number {
    const pending = this.creating();
    if (pending === null) {
      return 0;
    }
    if (node.kind === 'vault') {
      return pending.dir === '' && node.vault.id === pending.vaultId ? 1 : 0;
    }
    return node.vaultId === pending.vaultId &&
      node.entry.type === 'directory' &&
      node.entry.relativePath === pending.dir
      ? node.depth + 2
      : 0;
  }

  protected keyOf(node: VisibleNode): string {
    return keyOf(node);
  }

  /** Types the rows the tree template is given. */
  protected rowsOf(nodes: readonly VisibleNode[]): readonly VisibleNode[] {
    return nodes;
  }

  protected isCollapsed(key: string): boolean {
    return !this.tree.isExpanded(key);
  }

  protected toggleFolder(key: string): void {
    this.tree.toggleFolder(key);
  }

  protected toggleProject(): void {
    this.tree.toggleVaultSection(PROJECT_SECTION);
  }

  /** The project's head carries what its main folder's row would: the menu and the drop. */
  protected onProjectMenu(event: MouseEvent): void {
    const main = this.headlessVault();
    if (main !== null) {
      this.openVaultMenu(event, main);
    }
  }

  protected onProjectDragOver(event: DragEvent): void {
    const main = this.headlessVault();
    if (main !== null) {
      this.onVaultRowDragOver(event, main);
    }
  }

  protected onProjectDrop(event: DragEvent): void {
    const main = this.headlessVault();
    if (main !== null) {
      this.onVaultRowDrop(event, main);
    }
  }

  protected async onChooseNotes(): Promise<void> {
    this.closeMenus();
    await this.ws.chooseNotesFolder();
  }

  protected toggleVaultSection(vaultId: string): void {
    this.tree.toggleVaultSection(vaultId);
  }

  /**
   * Header toggle: "Expand all" when any folder is still collapsed, else
   * "Collapse all" (which is the default state, so the button usually
   * expands).
   */
  protected toggleAllFolders(): void {
    this.tree.toggleAllFolders();
  }

  /** The row's plugin-contributed decoration (SDK 1.17 -- the git status), or `null`. */
  protected decorationOf(vaultId: string, relativePath: string): RowDecoration | null {
    return this.decorations.decorationFor(vaultId, relativePath);
  }

  /**
   * The row tooltip: the absolute OS path (req: the hover tooltip shows the
   * whole path and name), plus what the decoration says and that no search has the entry.
   */
  protected titleOf(vaultId: string, { relativePath, ignored }: VaultFileEntry): string {
    const root = this.vault.vaults().find((v) => v.id === vaultId)?.path;
    const path = absolutePath(root, relativePath);
    const tooltip = this.decorationOf(vaultId, relativePath)?.tooltip;
    const notes = [tooltip, ignored === true ? this.i18n.t('files.ignored') : undefined].filter((note) => note !== undefined && note !== '');
    return [path, ...notes].join(' · ');
  }

  protected onFolderClick(vaultId: string, entry: VaultFileEntry, event?: MouseEvent): void {
    const mod = pointerModifiers(event);
    this.tree.applyPointerSelection(docKey(vaultId, entry.relativePath), mod);
    // Ctrl/Shift clicks adjust the selection only -- they must not fold the
    // folder out from under the user.
    if (!mod?.shiftKey && !mod?.ctrlKey) {
      this.tree.toggleFolder(docKey(vaultId, entry.relativePath));
    }
  }

  protected onFileClick(vaultId: string, entry: VaultFileEntry, event?: MouseEvent): void {
    if (entry.type !== 'file') {
      return;
    }
    const mod = pointerModifiers(event);
    this.tree.applyPointerSelection(docKey(vaultId, entry.relativePath), mod);
    if (!mod?.shiftKey && !mod?.ctrlKey) {
      this.operations.open(vaultId, entry.relativePath);
    }
  }

  /**
   * File-explorer keyboard navigation on the tree container: Up/Down move
   * the cursor one visible row (Shift extends the selection's range, Ctrl
   * moves the cursor alone), Right/Left expand/collapse a folder or vault
   * section (or step in/out), Enter opens the cursor file -- every selected
   * file, when the selection is multi-row -- and Space toggles a folder or
   * vault section, Delete deletes the selection, Ctrl+C copies it (req-765). Every handled key calls
   * `preventDefault()` so the container does not also scroll.
   */
  protected onTreeKeydown(event: KeyboardEvent): void {
    // An open inline name field (create / rename / vault rename) owns every
    // key but Enter, Escape and blur -- those it handles itself. Without this
    // guard the tree stole the cursor keys (moving the selection and, through
    // the focus-follow's blur, even committing the field), and Delete ran the
    // tree's delete on the selected file while its name was being edited.
    // A target-identity check would be wrong: focused row buttons bubble
    // here legitimately (bug-7's roving focus).
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    const nodes = this.tree.visibleNodes();
    if (nodes.length === 0) {
      return;
    }
    const idx = nodes.findIndex((n) => keyOf(n) === this.tree.selected());
    const current = idx >= 0 ? nodes[idx] : null;
    const mod = { shiftKey: event.shiftKey, ctrlKey: event.ctrlKey || event.metaKey };

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.tree.selectAt(nodes, idx < 0 ? 0 : Math.min(idx + 1, nodes.length - 1), mod);
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.tree.selectAt(nodes, idx < 0 ? nodes.length - 1 : Math.max(idx - 1, 0), mod);
        break;
      case 'ArrowRight': {
        event.preventDefault();
        if (!current) {
          this.tree.selectAt(nodes, 0);
          break;
        }
        if (current.kind === 'vault') {
          if (this.tree.collapsedVaults().has(current.vault.id)) {
            this.tree.toggleVaultSection(current.vault.id);
          } else {
            const child = nodes[idx + 1];
            if (child?.kind === 'entry') {
              this.tree.selectAt(nodes, idx + 1, mod);
            }
          }
        } else if (current.entry.type === 'directory') {
          const key = docKey(current.vaultId, current.entry.relativePath);
          if (!this.tree.isExpanded(key)) {
            this.tree.toggleFolder(key);
          } else {
            const child = nodes[idx + 1];
            if (
              child?.kind === 'entry' &&
              child.vaultId === current.vaultId &&
              child.entry.relativePath.startsWith(`${current.entry.relativePath}/`)
            ) {
              this.tree.selectAt(nodes, idx + 1, mod);
            }
          }
        }
        break;
      }
      case 'ArrowLeft': {
        event.preventDefault();
        if (!current) {
          this.tree.selectAt(nodes, 0);
          break;
        }
        if (current.kind === 'vault') {
          if (!this.tree.collapsedVaults().has(current.vault.id)) {
            this.tree.toggleVaultSection(current.vault.id);
          }
          break;
        }
        const key = docKey(current.vaultId, current.entry.relativePath);
        if (current.entry.type === 'directory' && this.tree.isExpanded(key)) {
          this.tree.toggleFolder(key);
        } else {
          const parent = parentDir(current.entry.relativePath);
          // From a root entry the step goes back up to the vault row -- the
          // main folder has none under a workspace (req-605): stay put.
          if (parent || current.vaultId !== this.tree.headlessVaultId()) {
            this.tree.select(parent ? docKey(current.vaultId, parent) : current.vaultId);
          }
        }
        break;
      }
      case 'Enter':
      case ' ': {
        const multi = this.tree.selection().size > 1;
        // A focused node <button> activates itself -- only act here when the
        // scroll container itself has focus, or when the selection is
        // multi-row (native activation would open just the focused row).
        if (!current || (event.target !== event.currentTarget && !multi)) {
          break;
        }
        event.preventDefault();
        if (multi && event.key === 'Enter') {
          this.operations.openAll(this.tree.selectedEntries());
          break;
        }
        if (current.kind === 'vault') {
          this.tree.toggleVaultSection(current.vault.id);
        } else if (current.entry.type === 'directory') {
          this.tree.toggleFolder(docKey(current.vaultId, current.entry.relativePath));
        } else {
          this.onFileClick(current.vaultId, current.entry);
        }
        break;
      }
      case 'Delete': {
        event.preventDefault();
        if (current?.kind === 'entry') {
          void this.deleteEntries(this.tree.selectedEntries());
        }
        break;
      }
      case 'c':
      case 'C': {
        // Ctrl+C copies the selection, in the app and to the system
        // clipboard (req-765). preventDefault keeps the Edit menu's copy
        // role from running a native copy on top.
        if (mod.ctrlKey && !event.shiftKey && !event.altKey && current?.kind === 'entry') {
          event.preventDefault();
          void this.operations.copy(this.tree.selectedEntries());
        }
        break;
      }
    }
  }

  /**
   * Wait for the `.selected` class to land, then keep the cursor row in view
   * and move DOM focus onto it (bug-7): rows are `<button>`s, so Enter/Space
   * activate whatever row holds focus -- without this, focus stayed on the
   * originally-clicked row and Enter re-activated *that* instead of the
   * highlighted one. Roving tabindex keeps the tree at one tab stop.
   * What took the focus in between, such as the quick switcher, keeps it: the keys typed there would be lost.
   */
  private followFocus(): void {
    const from = document.activeElement;
    setTimeout(() => {
      const now = document.activeElement;
      if (now !== from && now !== document.body && !this.host.contains(now)) {
        return;
      }
      const row = this.host.querySelector<HTMLElement>('.node.selected[tabindex="0"]');
      row?.scrollIntoView({ block: 'nearest' });
      row?.focus({ preventScroll: true });
    }, 0);
  }

  /** `F6` into the panel: the keys go to the selected row, else to the first, so arrows and Enter work at once. */
  protected onAreaEnter(event: Event): void {
    const rows = [...this.host.querySelectorAll<HTMLElement>('.node:not(.editing)')];
    let row = rows.find((each) => each.matches('.selected[tabindex="0"]'));
    if (row === undefined) {
      const first = this.tree.visibleNodes()[0];
      row = rows[0];
      if (row === undefined || first === undefined) {
        return;
      }
      this.tree.select(keyOf(first));
    }
    event.preventDefault();
    row.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
  }

  /** Manual "re-read every vault from disk" (a full round in main, ADR-0045). */
  protected onRefreshFromMenu(): void {
    this.vaultMenu.set(null);
    void this.vault.refresh({ force: true });
  }

  /** The row's tooltip: the folder, and which vault new notes go to. */
  protected vaultTitle(vault: { readonly path: string; readonly active: boolean }): string {
    return vault.active && this.notesVault() === null ? `${vault.path} · Active folder` : vault.path;
  }

  /** The source a root row stands for in the active workspace, or null on plain vaults. */
  protected sourceOf(vaultId: string): WorkspaceSourceView | null {
    return this.ws.active()?.sources.find((s) => s.vaultId === vaultId) ?? null;
  }

  /**
   * The line over the roots when the workspace's definition came from one of its repositories
   * or repositories with a URL are not on this device (req-508b): `null` when neither holds.
   */
  protected readonly sharedNotice = computed<{ from: string | null; missing: number } | null>(() => {
    const active = this.ws.active();
    if (active === null) {
      return null;
    }
    const missing = active.sources.filter((s) => s.kind === 'repository' && s.url !== undefined && !s.exists && s.clone === undefined).length;
    const from = active.definitionIn === 'main' ? null : active.definitionIn;
    return from === null && missing === 0 ? null : { from, missing };
  });

  protected onClone(name: string, event: Event): void {
    event.stopPropagation();
    const active = this.ws.active();
    if (active !== null) {
      void this.ws.clone(active.id, name);
    }
  }

  /** req-645: *Make first commit* under an empty clone's root; git's refusal replaces the empty state until retried. */
  protected readonly firstCommitError = signal<{ readonly name: string; readonly detail: string } | null>(null);

  protected async onFirstCommit(name: string): Promise<void> {
    const active = this.ws.active();
    if (active === null) {
      return;
    }
    this.firstCommitError.set(null);
    const refused = await this.ws.firstCommit(active.id, name);
    if (refused !== null) {
      this.firstCommitError.set({ name, detail: refused });
    }
  }

  /** A plugin's item on a folder's row: the click is the item's, not the row's. */
  protected onRootItem(item: FilesRootItem, event: Event): void {
    event.stopPropagation();
    item.open(event.currentTarget as HTMLElement);
  }

  protected onCancelClone(name: string, event: Event): void {
    event.stopPropagation();
    const active = this.ws.active();
    if (active !== null) {
      this.ws.cancelClone(active.id, name);
    }
  }

  protected onCloneAll(): void {
    const active = this.ws.active();
    if (active !== null) {
      void this.ws.cloneMissing(active.id);
    }
  }

  protected onLocate(vaultId: string, event: Event): void {
    event.stopPropagation();
    const active = this.ws.active();
    if (active !== null) {
      void this.ws.locate(active.id, vaultId);
    }
  }

  protected onRemoveSource(vaultId: string): void {
    this.closeMenus();
    const active = this.ws.active();
    const source = this.sourceOf(vaultId);
    if (active !== null && source !== null && source.kind !== 'main') {
      void this.ws.removeSource(active.id, source.name);
    }
  }

  protected onWorkspaceSettings(): void {
    this.closeMenus();
    this.settingsTab.open('vault');
  }

  protected async onAddVault(): Promise<void> {
    this.vaultMenu.set(null);
    await this.operations.addVault();
  }

  protected async onSetActiveVault(vaultId: string): Promise<void> {
    this.vaultMenu.set(null);
    await this.operations.setActiveVault(vaultId);
  }

  protected startVaultRename(): void {
    const menu = this.vaultMenu();
    this.vaultMenu.set(null);
    if (menu) {
      this.renamingVault.set({ vaultId: menu.vault.id });
    }
  }

  protected cancelVaultRename(): void {
    this.renamingVault.set(null);
  }

  protected async commitVaultRename(rawName: string): Promise<void> {
    const pending = this.renamingVault();
    this.renamingVault.set(null);
    if (pending) {
      await this.operations.renameVault(pending.vaultId, rawName);
    }
  }

  protected async onRevealVault(vaultId: string): Promise<void> {
    this.vaultMenu.set(null);
    await this.operations.revealVault(vaultId);
  }

  protected async onRemoveVault(vault: VaultStatus): Promise<void> {
    this.vaultMenu.set(null);
    await this.operations.removeVault(vault);
  }

  /**
   * Drag a file onto the editor to link it (req-598): carry the
   * doc key (`vaultId::path`, ADR-0051) on a private type the editor's drop
   * handler reads and turns into a link (never the contents). When the row
   * is part of a multi-selection, every selected file rides along on
   * `application/x-drey-vault-paths`, one doc key per line, and the editor
   * writes one link each. The same gesture is also an intra/inter-panel
   * move candidate -- `dragEntry` arms that half (the dragged row only).
   * `text/plain` keeps the bare path for external drops.
   */
  protected onFileDragStart(event: DragEvent, vaultId: string, entry: VaultFileEntry): void {
    if (entry.type !== 'file' || !event.dataTransfer) {
      return;
    }
    event.dataTransfer.setData('application/x-drey-vault-path', docKey(vaultId, entry.relativePath));
    const selected = this.tree
      .selectedEntries()
      .filter((t) => t.entry.type === 'file');
    const inSelection = selected.some(
      (t) => t.vaultId === vaultId && t.entry.relativePath === entry.relativePath,
    );
    if (inSelection && selected.length > 1) {
      event.dataTransfer.setData(
        'application/x-drey-vault-paths',
        selected.map((t) => docKey(t.vaultId, t.entry.relativePath)).join('\n'),
      );
    }
    event.dataTransfer.setData('text/plain', entry.relativePath);
    // Both halves of this gesture must be in effectAllowed: the editor's
    // drop handler negotiates `copy`, the tree rows (req-23 moves) `move`.
    // A `copyLink` here made Chromium refuse every tree drop (no-drop
    // cursor, `drop` never fires) -- file drags could not move at all.
    event.dataTransfer.effectAllowed = 'copyMove';
    this.dragEntry.set({ vaultId, entry });
  }

  /**
   * A folder drag is intra-panel only: no dataTransfer types at all (with
   * none, nothing outside this panel reacts; `effectAllowed: 'move'` shows
   * the move cursor), the dragged entry lives in `dragEntry`.
   */
  protected onFolderDragStart(event: DragEvent, vaultId: string, entry: VaultFileEntry): void {
    if (!event.dataTransfer) {
      return;
    }
    event.dataTransfer.effectAllowed = 'move';
    this.dragEntry.set({ vaultId, entry });
  }

  /** Fires after a completed *or* cancelled drag -- always clears the state. */
  protected onDragEnd(): void {
    this.dragEntry.set(null);
    this.dropHover.set(null);
  }

  protected onRowDragOver(event: DragEvent, vaultId: string, entry: VaultFileEntry): void {
    if (!canDropOnEntry(this.dragEntry(), vaultId, entry)) {
      return; // no preventDefault -> the browser shows no-drop, drop won't fire
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.dropHover.set(docKey(vaultId, entry.relativePath));
  }

  protected onRowDragLeave(event: DragEvent, vaultId: string, entry: VaultFileEntry): void {
    if (this.dropHover() === docKey(vaultId, entry.relativePath)) {
      this.dropHover.set(null);
    }
  }

  protected onRowDrop(event: DragEvent, vaultId: string, entry: VaultFileEntry): void {
    event.stopPropagation();
    this.dropHover.set(null);
    const dragged = this.dragEntry();
    this.dragEntry.set(null);
    if (dragged === null || !canDropOnEntry(dragged, vaultId, entry)) {
      return;
    }
    event.preventDefault();
    void this.moveInto(dragged, vaultId, destinationDir(entry));
  }

  protected onVaultRowDragOver(event: DragEvent, vault: VaultStatus): void {
    if (!canDropOnVault(this.dragEntry(), vault)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.dropHover.set(vault.id);
  }

  protected onVaultRowDragLeave(event: DragEvent, vault: VaultStatus): void {
    if (this.dropHover() === vault.id) {
      this.dropHover.set(null);
    }
  }

  protected onVaultRowDrop(event: DragEvent, vault: VaultStatus): void {
    event.stopPropagation();
    this.dropHover.set(null);
    const dragged = this.dragEntry();
    this.dragEntry.set(null);
    if (dragged === null || !canDropOnVault(dragged, vault)) {
      return;
    }
    event.preventDefault();
    void this.moveInto(dragged, vault.id, '');
  }

  /** Moves the dragged entry and reveals where it went. */
  private async moveInto(dragged: TreeTarget, toVaultId: string, destDir: string): Promise<void> {
    if (await this.operations.move(dragged.vaultId, dragged.entry.relativePath, toVaultId, destDir)) {
      this.tree.expandAncestors(toVaultId, destDir);
      this.tree.unfoldVault(toVaultId);
    }
  }

  protected openTreeMenu(event: MouseEvent, vaultId: string, entry?: VaultFileEntry): void {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    // Right-clicking outside a multi-selection collapses it onto that row,
    // so "Delete" can't surprise-delete rows the user doesn't see. Inside a
    // multi-selection the menu acts on all of it (see `onDelete`).
    const selection = this.tree.selection();
    if (entry && selection.size > 1 && !selection.has(docKey(vaultId, entry.relativePath))) {
      this.tree.select(docKey(vaultId, entry.relativePath));
    }
    this.menu.set({
      x: event.clientX,
      y: event.clientY,
      vaultId,
      dir: entry ? destinationDir(entry) : '',
      entry: entry ?? null,
      privacy: entry?.type === 'directory' ? this.privacy.actionFor(vaultId, entry.relativePath) : null,
      foreign: entry?.type === 'directory' ? this.privacy.foreignActionFor(vaultId, entry.relativePath) : null,
      pluginItems: this.pluginMenuItems.itemsFor({
        vaultId,
        vaultName: this.vault.vaults().find((v) => v.id === vaultId)?.name ?? '',
        path: entry?.relativePath ?? '',
        type: entry?.type ?? 'directory',
      }),
    });
  }

  protected openVaultMenu(event: MouseEvent, vault: VaultStatus): void {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.vaultMenu.set({
      x: event.clientX,
      y: event.clientY,
      vault,
      pluginItems: this.pluginMenuItems.itemsFor({
        vaultId: vault.id,
        vaultName: vault.name,
        path: '',
        type: 'directory',
      }),
    });
  }

  protected onTogglePrivate(): void {
    const menu = this.takeMenu();
    if (menu?.entry && menu.privacy) {
      void this.privacy.apply(menu.privacy, menu.vaultId, menu.entry.relativePath);
    }
  }

  protected onToggleForeign(): void {
    const menu = this.takeMenu();
    if (menu?.entry && menu.foreign) {
      void this.privacy.applyForeign(menu.foreign, menu.vaultId, menu.entry.relativePath);
    }
  }

  /** Runs one plugin-contributed menu row (SDK 1.32); the menu closes first. */
  protected runPluginItem(item: FilesContextMenuItem): void {
    this.closeMenus();
    void item.run();
  }

  protected closeMenus(): void {
    this.menu.set(null);
    this.vaultMenu.set(null);
  }

  /** Closes the row menu and hands back what it was opened on. */
  private takeMenu(): TreeMenu | null {
    const menu = this.menu();
    this.closeMenus();
    return menu;
  }

  protected startCreate(kind: 'file' | 'directory'): void {
    const menu = this.takeMenu();
    if (!menu) {
      return;
    }
    this.beginCreate(kind, menu.vaultId, menu.dir);
  }

  /** New file / New folder from a root row's menu: at that root's top level (req-772). */
  protected startVaultCreate(kind: 'file' | 'directory'): void {
    const menu = this.vaultMenu();
    this.closeMenus();
    if (menu) {
      this.beginCreate(kind, menu.vault.id, '');
    }
  }

  private beginCreate(kind: 'file' | 'directory', vaultId: string, dir: string): void {
    this.creating.set({ kind, vaultId, dir });
    // The input row renders under its target, so the target must be visible.
    this.tree.unfoldVault(vaultId);
    this.tree.expandAncestors(vaultId, dir);
  }

  protected cancelCreate(): void {
    this.creating.set(null);
  }

  protected async commitCreate(rawName: string): Promise<void> {
    const pending = this.creating();
    this.creating.set(null);
    if (pending) {
      await this.operations.create(pending.kind, pending.vaultId, pending.dir, rawName);
    }
  }

  /**
   * Mark the right-clicked entry for a later "Paste" -- the whole
   * selection when the row is part of a multi-selection (req-765) -- and
   * put it on the system clipboard.
   */
  protected onCopy(): void {
    const menu = this.takeMenu();
    const entry = menu?.entry;
    if (!menu || !entry) {
      return;
    }
    const selection = this.tree.selection();
    const inSelection = selection.size > 1 && selection.has(docKey(menu.vaultId, entry.relativePath));
    void this.operations.copy(inSelection ? this.tree.selectedEntries() : [{ vaultId: menu.vaultId, entry }]);
  }

  /** The label of the menu's Paste row: the one name, or how many entries are marked. */
  protected pasteLabel(clip: readonly PanelClipEntry[]): string {
    return this.i18n.t('files.paste', { count: clip.length, name: clip[0]?.name ?? '' });
  }

  /** Paste the marked entries into the right-clicked folder (or vault root). */
  protected async onPaste(): Promise<void> {
    const menu = this.takeMenu();
    if (menu && (await this.operations.paste(menu.vaultId, menu.dir))) {
      this.tree.expandAncestors(menu.vaultId, menu.dir);
    }
  }

  protected async onDuplicate(): Promise<void> {
    const menu = this.takeMenu();
    if (menu?.entry) {
      await this.operations.duplicate(menu.vaultId, menu.entry.relativePath);
    }
  }

  protected async onExportPdf(): Promise<void> {
    const menu = this.takeMenu();
    if (menu?.entry) {
      await this.operations.exportPdf(menu.vaultId, menu.entry.relativePath);
    }
  }

  /**
   * Row menu: opens the file pinned ("Open in new tab") -- a pinned tab is
   * never the tab the next plain open replaces, so it stays; already open,
   * it is revealed and pinned.
   */
  protected onOpenInNewTab(): void {
    const menu = this.takeMenu();
    if (menu?.entry?.type === 'file') {
      this.operations.openPinned(menu.vaultId, menu.entry.relativePath);
    }
  }

  protected async onRevealEntry(): Promise<void> {
    const menu = this.takeMenu();
    if (menu?.entry) {
      await this.operations.reveal(menu.vaultId, menu.entry.relativePath);
    }
  }

  /** Row menu: opens the OS terminal in the entry's folder (a file's parent). */
  protected async onOpenInTerminal(): Promise<void> {
    const menu = this.takeMenu();
    if (menu) {
      await this.operations.openInTerminal(menu.vaultId, menu.dir);
    }
  }

  protected startRename(): void {
    const menu = this.takeMenu();
    if (menu?.entry) {
      this.renaming.set({ vaultId: menu.vaultId, entry: menu.entry });
    }
  }

  protected cancelRename(): void {
    this.renaming.set(null);
  }

  protected async commitRename(rawName: string): Promise<void> {
    const pending = this.renaming();
    this.renaming.set(null);
    if (pending) {
      await this.operations.rename(pending.vaultId, pending.entry, rawName);
    }
  }

  protected async onDelete(): Promise<void> {
    const menu = this.takeMenu();
    const entry = menu?.entry;
    if (!menu || !entry) {
      return;
    }
    // Right-clicking inside a multi-selection deletes the whole selection;
    // anywhere else it stays a single-entry delete.
    const selection = this.tree.selection();
    const inSelection = selection.size > 1 && selection.has(docKey(menu.vaultId, entry.relativePath));
    await this.deleteEntries(inSelection ? this.tree.selectedEntries() : [{ vaultId: menu.vaultId, entry }]);
  }

  private async deleteEntries(targets: TreeTarget[]): Promise<void> {
    if (await this.operations.deleteEntries(targets)) {
      this.tree.forgetDeleted(targets);
    }
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.closeMenus();
    this.renaming.set(null);
    this.renamingVault.set(null);
    // A second Escape (or one with no menu open) collapses a multi-selection
    // back to the cursor row.
    this.tree.collapseSelectionToCursor();
  }
}

/** The modifier half of a pointer event that adjusts the selection. */
function pointerModifiers(event?: MouseEvent): SelectionModifiers | undefined {
  if (!event) {
    return undefined;
  }
  return { shiftKey: event.shiftKey, ctrlKey: event.ctrlKey || event.metaKey };
}
