import { Injectable, computed, inject, signal } from '@angular/core';
import { moveLineDown, moveLineUp, selectAll, selectLine } from '@codemirror/commands';
import { surfaceRedo, surfaceUndo } from '@markdown-surface/read-only-reason';
import { openSearchPanel } from '@codemirror/search';
import type { EditorView } from '@codemirror/view';
import { HelpService } from '../help/help.service';
import { UpdateService } from '../services/update.service';
import { KeybindingService, selectAllInFocus } from '../keybindings';
import { DockService, WidgetId, WidgetRegistryService } from '../dock';
import {
  MenuContributionsService,
  type ContributableMenu,
} from '../plugin-host';
import { ViewService } from '../views';
import { PaneService } from '../panes';
import { DocHistoryService } from '../services/doc-history.service';
import { EditorService } from '../services/editor.service';
import { EditTargetService } from '../services/edit-target.service';
import { SettingsService } from '../services/settings.service';
import { SettingsTabService } from '../settings/settings-tab.service';
import { VaultService } from '../vault';
import { WorkspaceService } from '../workspace';
import { ZenService } from '../services/zen.service';
import { WindowChromeService } from './window-chrome.service';
import type { MessageKey } from '../../../shared/i18n';
import { I18nService } from '../i18n';
import { duplicateSelection } from '@markdown-surface/markdown-commands';
import type { EditCommand } from '../../../shared/ipc-api';
import type { MenuContribution } from '../../../shared/plugin-api/renderer';

export type MenuId = 'file' | 'edit' | 'selection' | 'view' | 'help';

/** One row in a menu popover. `run` absent => the row is shown disabled. */
export interface MenuItem {
  readonly kind: 'item';
  readonly label: string;
  /** Shortcut hint, right-aligned (mono). */
  readonly hint?: string;
  readonly run?: () => void;
  /** When set, a check mark shows while it returns true. */
  readonly checked?: () => boolean;
}

export interface MenuSeparator {
  readonly kind: 'separator';
}

export type MenuRow = MenuItem | MenuSeparator;

export interface MenuDef {
  readonly id: MenuId;
  readonly label: string;
  readonly rows: readonly MenuRow[];
}

const SEP: MenuSeparator = { kind: 'separator' };

/**
 * Backs the HTML menu bar in `Titlebar` (the window is frameless, so
 * File/Edit/Selection/View live here). Open/close + hover-switch
 * behaviour is DESIGN.md "Titlebar": click toggles a menu; while one is
 * open, hovering a sibling switches to it; an outside click closes.
 *
 * Wired rows call through `KeybindingService` (so the command and its
 * shortcut stay one definition) or a service directly. Un-wired rows are
 * rendered disabled -- they are placeholders for later milestones, not
 * dead code to delete.
 */
@Injectable({ providedIn: 'root' })
export class MenuService {
  private readonly keys = inject(KeybindingService);
  private readonly dock = inject(DockService);
  private readonly panes = inject(PaneService);
  private readonly views = inject(ViewService);
  private readonly editor = inject(EditorService);
  private readonly history = inject(DocHistoryService);
  private readonly editTarget = inject(EditTargetService);
  private readonly settings = inject(SettingsService);
  private readonly settingsTab = inject(SettingsTabService);
  private readonly vault = inject(VaultService);
  private readonly widgets = inject(WidgetRegistryService);
  private readonly contributions = inject(MenuContributionsService);
  private readonly windowChrome = inject(WindowChromeService);
  private readonly zen = inject(ZenService);
  private readonly help = inject(HelpService);
  private readonly update = inject(UpdateService);
  private readonly i18n = inject(I18nService);
  private readonly workspaces = inject(WorkspaceService);

  /** The menu button's list (File … Help) is open. */
  readonly rootOpen = signal(false);
  /** The submenu shown beside the list, or null. */
  readonly open = signal<MenuId | null>(null);
  /**
   * The title bar is narrow: back and forward have moved into the menu
   * (rule 3), as the list's first two rows.
   */
  readonly compact = signal(false);

  /** The menu button: opens the list (File highlighted by the caller) or closes everything. */
  toggleRoot(): void {
    if (this.rootOpen()) {
      this.close();
    } else {
      this.rootOpen.set(true);
    }
  }

  /** Opens the list with `id`'s submenu beside it (Alt+F and friends, a hover, a click). */
  toggle(id: MenuId): void {
    this.rootOpen.set(true);
    this.open.update((cur) => (cur === id ? null : id));
  }

  /** Hovering a row of the open list shows that row's submenu. */
  hover(id: MenuId): void {
    if (this.rootOpen() && this.open() !== id) {
      this.open.set(id);
    }
  }

  close(): void {
    this.open.set(null);
    this.rootOpen.set(false);
  }

  /** Back and forward, for the narrow title bar's menu (they run and close). */
  readonly historyRows = computed<readonly MenuItem[]>(() => [
    {
      kind: 'item',
      label: this.i18n.t('titlebar.go_back'),
      ...(this.hint('doc.back') !== undefined ? { hint: this.hint('doc.back') } : {}),
      ...(this.history.canBack() ? { run: () => { this.close(); void this.history.back(); } } : {}),
    },
    {
      kind: 'item',
      label: this.i18n.t('titlebar.go_forward'),
      ...(this.hint('doc.forward') !== undefined ? { hint: this.hint('doc.forward') } : {}),
      ...(this.history.canForward() ? { run: () => { this.close(); void this.history.forward(); } } : {}),
    },
  ]);

  /**
   * A registry command's chord in effect, as the row prints it — the
   * user's chord since milestone 75; `undefined` for none.
   */
  private hint(commandId: string): string | undefined {
    return this.keys.hint(commandId) || undefined;
  }

  /** *Divide right* or *Divide down*: greyed with its reason in the place of the chord while it cannot run. */
  private divideItem(label: MessageKey, commandId: string): MenuItem {
    const blocked = this.keys.blocked(commandId);
    return { kind: 'item', label: this.i18n.t(label), hint: blocked ?? this.hint(commandId), run: blocked === null ? () => this.run(commandId) : undefined };
  }

  /**
   * A contributed row that runs a registered command shows that command's
   * chord in effect; any other row keeps the hint it brought.
   */
  private contributionHint(item: MenuContribution): { hint?: string } {
    const hint =
      item.commandId !== undefined && this.keys.isRegistered(item.commandId)
        ? this.hint(item.commandId)
        : item.hint;
    return hint !== undefined ? { hint } : {};
  }

  /** A row for a command a plugin brings: none while the plugin is not there. */
  private commandRow(label: string, commandId: string): MenuRow[] {
    return this.keys.isRegistered(commandId) ? [{ kind: 'item', label, hint: this.hint(commandId), run: () => this.run(commandId) }] : [];
  }

  private run(commandId: string): void {
    this.close();
    this.keys.run(commandId);
  }

  /**
   * A standard editing command from the Edit / Selection menu -- also the
   * clipboard rows of the editor's right-click menu.
   *
   * When a CodeMirror surface last held focus, act on it directly:
   * `undo` / `redo` (by the surface's read-only reason, D-100) / `selectAll` as CM commands (a menu click can't reach
   * CM's private history through `webContents.undo()`, and
   * `document.execCommand('undo')` is a no-op on CM's contenteditable),
   * and `cut` / `copy` / `paste` as native `webContents` clipboard ops
   * *after re-focusing the view* so the OS clipboard acts on the editor
   * and not on whatever the menu click left focused. With no editor
   * focused (a native `<input>` in Settings, the entry topic field) fall
   * straight through to `webContents`.
   *
   * The right-click menu passes the view of the surface it was opened on
   * (`target`) so the command lands there instead of on the last-focused
   * pane editor -- plugin composer surfaces never register with
   * `EditTargetService`, and a right-click must act where it clicked.
   */
  execEdit(command: EditCommand, target?: EditorView | null): void {
    this.close();
    const view = target !== undefined ? target : this.editTarget.view;
    const api = typeof window !== 'undefined' ? window.dreyApi : undefined;
    if (view) {
      view.focus();
      if (command === 'undo') {
        surfaceUndo(view);
        return;
      }
      if (command === 'redo') {
        surfaceRedo(view);
        return;
      }
      if (command === 'selectAll') {
        selectAll(view);
        return;
      }
    }
    if (command === 'selectAll' && selectAllInFocus(document)) {
      return;
    }
    void api?.execEditCommand(command);
  }

  /**
   * A menu row that runs a CodeMirror command against the surface that last
   * held focus. Returns `undefined` when there is none, so the row renders
   * disabled (the menu template keys off a missing `run`).
   */
  private editorRow(
    label: string,
    hint: string,
    command: (view: EditorView) => boolean,
    refocus = true,
  ): MenuItem {
    return {
      kind: 'item',
      label,
      hint: hint || undefined,
      run: this.editTarget.hasView()
        ? () => {
            this.close();
            const view = this.editTarget.view;
            if (view) {
              command(view);
              // Give focus back to the editor afterwards -- except for
              // commands that move focus somewhere deliberate (the search
              // panel's input).
              if (refocus) {
                view.focus();
              }
            }
          }
        : undefined,
    };
  }

  /**
   * A View-menu row that shows / hides a panel (ADR-0034): the check mark
   * says whether it is on screen (D-184), and a click does what its icon in
   * the dock strip does.
   */
  private widgetRow(id: WidgetId, label: string): MenuItem {
    return {
      kind: 'item',
      label,
      checked: () => this.dock.shown(id),
      run: () => {
        this.close();
        this.dock.toggle(id);
      },
    };
  }

  /**
   * Plugin-contributed rows for one menu (ADR-0044), appended after
   * the built-ins behind a separator. A row runs a registered command or
   * the contribution's own closure; `run` absent renders it disabled.
   */
  private contributionRows(menu: ContributableMenu): MenuRow[] {
    const items = this.contributions.itemsFor(menu);
    if (items.length === 0) {
      return [];
    }
    return [
      SEP,
      ...items.map((item) => ({
        kind: 'item' as const,
        label: item.label,
        ...this.contributionHint(item),
        run: item.commandId
          ? () => this.run(item.commandId!)
          : item.run
            ? () => {
                this.close();
                item.run!();
              }
            : undefined,
      })),
    ];
  }

  readonly menus = computed<readonly MenuDef[]>(() => [
    {
      id: 'file',
      label: 'File',
      rows: [
        { kind: 'item', label: 'New note', hint: this.hint('note.new'), run: () => this.run('note.new') },
        SEP,
        // req-494 (ADR-0116): the first workspace is made here by hand; plain vaults keep *Add vault …* until then.
        { kind: 'item', label: this.i18n.t('workspace.new'), run: () => { this.close(); this.workspaces.creating.set(true); } },
        { kind: 'item', label: this.i18n.t('new_plugin.menu'), run: () => this.run('plugin.new') },
        ...(this.workspaces.enabled()
          ? []
          : [
              {
                kind: 'item' as const,
                label: this.i18n.t('files.vault.add'),
                run: () => {
                  this.close();
                  void this.vault.addVault();
                  this.dock.openAndExpand('files');
                },
              },
            ]),
        SEP,
        { kind: 'item', label: 'Save', hint: this.hint('note.save'), run: () => this.run('note.save') },
        {
          kind: 'item',
          label: 'Save all',
          hint: this.hint('note.saveAll'),
          run: () => this.run('note.saveAll'),
        },
        SEP,
        {
          kind: 'item',
          label: 'Settings',
          hint: this.hint('settings.open'),
          run: () => {
            this.close();
            this.settingsTab.open();
          },
        },
        ...this.contributionRows('file'),
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      rows: [
        { kind: 'item', label: 'Undo', hint: 'Ctrl Z', run: () => this.execEdit('undo') },
        { kind: 'item', label: 'Redo', hint: 'Ctrl Shift Z', run: () => this.execEdit('redo') },
        SEP,
        { kind: 'item', label: 'Cut', hint: 'Ctrl X', run: () => this.execEdit('cut') },
        { kind: 'item', label: 'Copy', hint: 'Ctrl C', run: () => this.execEdit('copy') },
        { kind: 'item', label: 'Paste', hint: 'Ctrl V', run: () => this.execEdit('paste') },
        SEP,
        this.editorRow('Find in note', 'Ctrl F', (view) => openSearchPanel(view), false),
        ...this.commandRow('Search all notes', 'search.open'),
        ...this.contributionRows('edit'),
      ],
    },
    {
      id: 'selection',
      label: 'Selection',
      rows: [
        { kind: 'item', label: 'Select all', hint: 'Ctrl A', run: () => this.execEdit('selectAll') },
        this.editorRow('Select line', 'Ctrl L', selectLine),
        SEP,
        this.editorRow('Duplicate selection', '', (view) => duplicateSelection(view)),
        this.editorRow('Move line up', 'Alt Up', moveLineUp),
        this.editorRow('Move line down', 'Alt Down', moveLineDown),
        // "Toggle task done" is a Tasks-plugin menu contribution now.
        ...this.contributionRows('selection'),
      ],
    },
    {
      id: 'view',
      label: 'View',
      rows: [
        {
          kind: 'item',
          label: 'Back',
          hint: this.hint('doc.back'),
          run: this.history.canBack() ? () => this.run('doc.back') : undefined,
        },
        {
          kind: 'item',
          label: 'Forward',
          hint: this.hint('doc.forward'),
          run: this.history.canForward() ? () => this.run('doc.forward') : undefined,
        },
        { kind: 'item', label: 'Go to file…', hint: this.hint('palette.files'), run: () => this.run('palette.files') },
        {
          kind: 'item',
          label: 'Command palette…',
          hint: this.hint('palette.commands'),
          run: () => this.run('palette.commands'),
        },
        SEP,
        {
          kind: 'item',
          label: 'Line numbers',
          hint: this.hint('editor.toggleLineNumbers'),
          checked: () => this.editor.lineNumbers(),
          run: () => this.run('editor.toggleLineNumbers'),
        },
        {
          kind: 'item',
          label: 'Left dock',
          hint: this.hint('dock.toggleLeft'),
          checked: () => !this.dock.sideFolded('left'),
          run: () => this.run('dock.toggleLeft'),
        },
        {
          kind: 'item',
          label: 'Right dock',
          hint: this.hint('dock.toggleRight'),
          checked: () => !this.dock.sideFolded('right'),
          run: () => this.run('dock.toggleRight'),
        },
        SEP,
        ...this.widgets
          .widgets()
          .filter((w) => w.removable && this.settings.widgetEnabled(w.id))
          .map((w) => this.widgetRow(w.id, w.title)),
        SEP,
        // The one zoom of the app: the whole window (req-475).
        {
          kind: 'item',
          label: this.i18n.t('view.zoom.in'),
          hint: this.hint('view.zoomIn'),
          run: () => this.run('view.zoomIn'),
        },
        {
          kind: 'item',
          label: this.i18n.t('view.zoom.out'),
          hint: this.hint('view.zoomOut'),
          run: () => this.run('view.zoomOut'),
        },
        {
          kind: 'item',
          label: this.i18n.t('view.zoom.reset'),
          hint: this.hint('view.zoomReset'),
          run: () => this.run('view.zoomReset'),
        },
        SEP,
        {
          kind: 'item',
          label: 'Zen mode',
          hint: 'Ctrl Alt Z',
          checked: () => this.zen.active(),
          run: () => this.run('view.toggleZen'),
        },
        {
          kind: 'item',
          label: 'Full screen',
          hint: this.hint('window.toggleFullScreen'),
          checked: () => this.windowChrome.fullscreen(),
          run: () => this.run('window.toggleFullScreen'),
        },
        {
          kind: 'item',
          label: this.i18n.t('area.focus_next'),
          hint: this.hint('pane.focusNext'),
          run: () => this.run('pane.focusNext'),
        },
        {
          kind: 'item',
          label: this.i18n.t('area.focus_previous'),
          hint: this.hint('pane.focusPrev'),
          run: () => this.run('pane.focusPrev'),
        },
        this.divideItem('pager.divide_right', 'pager.divideRight'),
        this.divideItem('pager.divide_down', 'pager.divideDown'),
        {
          kind: 'item',
          label: 'Reset layout',
          run: () => {
            this.close();
            // The active view back to its own default: docks, docked editor
            // panes, a preset's own tabs (ADR-0089, req-297).
            this.views.resetActive();
          },
        },
        SEP,
        // One entry: the title bar's views menu (req-439) holds switching, saving, resetting, renaming and deleting.
        { kind: 'item', label: 'Views', run: () => { this.close(); this.views.requestMenu(); } },
        ...this.contributionRows('view'),
      ],
    },
    {
      id: 'help',
      label: 'Help',
      rows: [
        { kind: 'item', label: 'User manual', hint: this.hint('help.manual'), run: () => this.run('help.manual') },
        {
          kind: 'item',
          label: 'Keyboard shortcuts',
          hint: this.hint('help.shortcuts'),
          run: () => this.run('help.shortcuts'),
        },
        {
          kind: 'item',
          label: 'Check for updates',
          run: () => {
            this.close();
            this.update.checkNow();
          },
        },
        SEP,
        {
          kind: 'item',
          label: 'About Drey',
          run: () => {
            this.close();
            this.settingsTab.open('about');
          },
        },
      ],
    },
  ]);
}
