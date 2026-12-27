import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  computed,
  effect,
  afterNextRender,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { formatDate } from '../../shared/timestamp';
import { ImageLightbox } from './image-viewer';
import { ClashDialog } from './changes';
import { ConfirmationDialog } from './confirmation-dialog/confirmation-dialog';
import { ConfirmDialog } from './confirm-dialog/confirm-dialog';
import { ConflictDialog } from './conflict';
import { ToolApprovalDialog, ToolApprovalService } from './tool-approval';
import { HistoryDialog, HistoryService } from './history';
import { DiffDialog } from './diff-view';
import { LinkUpdateDialog } from './link-update';
import { Palette, PaletteService } from './palette';
import { ExitConfirmDialog } from './exit-confirm-dialog/exit-confirm-dialog';
import { ExternalOpenService } from './external-open';
import { HelpService } from './help/help.service';
import { SessionService } from './session';
import { AppearanceService } from './services/appearance.service';
import { AssistantNameService } from './services/assistant-name.service';
import { ThemeService } from './services/theme.service';
import { DailyNoteService } from './services/daily-note.service';
import { EditorService } from './services/editor.service';
import { CommentOutbox } from './comments';
import { ExitConfirmService } from './services/exit-confirm.service';
import { DropGuardService } from './services/drop-guard.service';
import { DocHistoryService } from './services/doc-history.service';
import { WindowZoomService } from './services/window-zoom.service';
import { I18nService } from './i18n';
import { LogService } from './services/log.service';
import { McpBridgeService } from './services/mcp-bridge.service';
import { OpenDocsBridgeService } from './services/open-docs-bridge.service';
import { DIVIDE_REASONS, PagerService, PaneService, TAB_MOVES, type DivideReason } from './panes';
// eslint-disable-next-line drey/module-barrel -- through the barrel this import closes a runtime ring (check-cycles)
import { AreaRow } from './panes/pager/area-row';
import { SettingsService } from './services/settings.service';
import { AboutService } from './services/about.service';
import { VaultService } from './vault';
import { KeybindingService } from './keybindings';
import { Dock, DockService, PanelTabService } from './dock';
import { ViewService, ViewSpace } from './views';
import { Titlebar } from './titlebar';
import { Rail } from './rail';
import { NewPluginDialog, NewPluginService, NewWorkspaceDialog, NoDocument, WorkspaceService } from './workspace';
import { LiveBuildsButton } from './live/live-builds-button';
import { WindowChromeService } from './titlebar';
import { StatusBar } from './status-bar/status-bar';
import { TopicTabService } from './topic-page';
import { SettingsTabService } from './settings/settings-tab.service';
import { EditorContextMenu } from './editor-context-menu/editor-context-menu';
import { EditorContextMenuService } from './editor-context-menu/editor-context-menu.service';
import { EditorPrefsService } from './editor/editor-prefs.service';
import { ZenService } from './services/zen.service';
import { eraseFormatting } from '@markdown-surface/erase-formatting';
import { EditTargetService } from './services/edit-target.service';
import { installLinkNavigationGuard } from './services/link-navigation-guard';
import { EmojiPicker } from './emoji-picker/emoji-picker';
import { ToastHost } from './states';
import { TooltipService } from './tooltip';
import { watchScrollActivity } from './scrollbars/scroll-activity';
import { opensDailyNote } from './startup-daily';
import { focusShownText } from './startup-focus';
import { FocusRoundService } from './focus-round';

/**
 * Root shell: a custom titlebar with the HTML menu bar, then a
 * row of [left dock | main column | right dock], then a status bar. Panels
 * (calendar, files, search, open windows, assistant) live in the docks and
 * are opened/closed from each dock's icon strip and dragged/resized via
 * `DockService`.
 *
 * The centre column is a tab bar + editor (once at least one document is
 * open) above the bottom dock (empty by default). Quick-capture (`DailyNoteService`) wires the Ctrl+Alt+N hotkey
 * for the app's lifetime. Every pane resize is now a `DockService` edge /
 * splitter gesture -- `App` holds no imperative drag code.
 */
/**
 * The splash handover from the renderer's side: tells main to show the window and sets `data-startup="ready"` on
 * `<html>` (no visible effect) so a test can wait for the restored session. A reload starts a fresh document without it.
 */
function reportStartupReady(): void {
  document.documentElement.dataset['startup'] = 'ready';
  window.dreyApi?.reportStartupReady?.();
}

@Component({
  selector: 'app-root',
  imports: [
    Titlebar,
    Rail,
    LiveBuildsButton,
    NewPluginDialog,
    NewWorkspaceDialog,
    NoDocument,
    Dock,
    StatusBar,
    AreaRow,
    ClashDialog,
    ConfirmationDialog,
    LinkUpdateDialog,
    ConflictDialog,
    ToolApprovalDialog,
    HistoryDialog,
    DiffDialog,
    Palette,
    ConfirmDialog,
    ExitConfirmDialog,
    ImageLightbox,
    EditorContextMenu,
    EmojiPicker,
    ToastHost,
    ViewSpace,
  ],
  templateUrl: './app.html',
  styleUrls: ['./app.css', './dock/divider.css'],
})
export class App {
  protected readonly ipcAvailable = typeof window !== 'undefined' && !!window.dreyApi;
  protected readonly editor = inject(EditorService);
  protected readonly settings = inject(SettingsService);
  private readonly settingsTab = inject(SettingsTabService);
  /** Registers the `panel` doc kind before the session restores a panel standing as a tab (req-853). */
  private readonly panelTabs = inject(PanelTabService);
  /** The same for the topic pages, and their command. */
  private readonly topicTabs = inject(TopicTabService);
  protected readonly dock = inject(DockService);
  protected readonly zen = inject(ZenService);
  protected readonly views = inject(ViewService);
  private readonly tooltips = inject(TooltipService);

  /**
   * A folded side dock is out of the layout -- except during a panel drag,
   * when it shows like an empty dock does, so it can still be dropped into.
   */
  protected folded(side: 'left' | 'right' | 'bottom'): boolean {
    return this.dock.sideFolded(side) && !this.dock.dragActive();
  }
  protected readonly panes = inject(PaneService);
  /** The band's pager (req-763): `Ctrl+Alt+←/→` pull it by one document. */
  private readonly pager = inject(PagerService);
  private readonly vault = inject(VaultService);
  private readonly fileHistory = inject(HistoryService);

  /** The pane docked in each dock's editor band -- extends the dock render gates beyond widgets. */

  /** The row the docks share with the editor area; its size is what `DockService` fits the docks into. */
  private readonly layoutRow = viewChild<ElementRef<HTMLElement>>('layout');

  /** Reports the row's size to `DockService` now and on every change (window resize, zen, UI scale). */
  private watchLayoutSize(destroyRef: DestroyRef): void {
    const row = this.layoutRow()?.nativeElement;
    if (!row || typeof ResizeObserver === 'undefined') {
      return;
    }
    // The left rail shares the row but is not room for the docks or the editor.
    const railWidth = (): number => row.querySelector<HTMLElement>(':scope > app-rail')?.offsetWidth ?? 0;
    const report = (): void => {
      // In zen mode the docks are not laid out and the row is a rail's width wider: not a resize.
      if (this.zen.active()) {
        return;
      }
      this.dock.setLayoutSize({ width: row.clientWidth - railWidth(), height: row.clientHeight });
    };
    const observer = new ResizeObserver(report);
    observer.observe(row);
    report();
    destroyRef.onDestroy(() => observer.disconnect());
  }

  /** Guards the one-shot start-up effect. */
  private startupDone = false;

  constructor() {
    this.tooltips.start();
    watchScrollActivity();
    // Document history (back/forward, Alt+Arrow): recording starts
    // SUSPENDED -- the startup flows below mass-open tabs (session
    // restore, OS-collected files, the daily-note fallback) and none of
    // that churn is navigation. Resumed with a seed of whatever document
    // the user actually landed on.
    const history = inject(DocHistoryService);
    history.suspend();

    // No link may navigate the window away from the app (bug-11).
    installLinkNavigationGuard(window);

    // Subscribe to the quick-capture hotkey for the app's lifetime.
    inject(DailyNoteService).start();
    // Files the OS hands to Drey (Explorer "Open with", ADR-0054): later
    // launches arrive as a push; the launch's own files are pulled below,
    // once startup has settled.
    const externalOpen = inject(ExternalOpenService);
    externalOpen.start();

    // Native window title (`Drey · <branch>`): identifies the checkout /
    // worktree this instance was built from -- read by the taskbar and
    // Alt-Tab, never shown by the custom titlebar itself.
    void inject(AboutService).applyWindowTitle();
    // Mirror uncaught renderer errors + rejections into the log file.
    inject(LogService).install();

    // Install the window-level drag/drop navigation guard.
    inject(DropGuardService);
    // Instantiate so the selected theme's shell palette is applied on
    // startup and kept in sync (the editor swaps its own CM theme).
    inject(ThemeService);
    inject(AssistantNameService);
    // Instantiate so the app-wide accent + UI scale from Settings ->
    // Appearance are applied on startup and kept in sync.
    inject(AppearanceService);
    // Listen for MCP client write-confirmations / vault-changed pushes (ADR-0021).
    inject(McpBridgeService).start();
    // External tool calls that need the user's approval (ADR-0063).
    inject(ToolApprovalService).start();
    // What the vault tools ask about open tabs (ADR-0071).
    inject(OpenDocsBridgeService).start();
    // Answer main's save-before-exit question (bug-5) and show the dialog
    // when there are dirty documents.
    inject(ExitConfirmService).start();
    // Comments the last run could not write go into their files now, whether their notes are open or not.
    inject(CommentOutbox);
    // Install the capture-phase contextmenu listener that gives the editor
    // its own right-click menu in place of the OS one.
    inject(EditorContextMenuService).start();

    // Startup, once, after both the registered folders and the persisted config are
    // known: restore the previous session's layout + tabs (ADR-0043), then
    // fall back to opening today's daily note only if nothing was restored.
    // `vault.refresh()` re-runs after saves, so the boolean guard (not just
    // the signal) keeps this to a single pass.
    const session = inject(SessionService);
    const workspaces = inject(WorkspaceService);
    const viewService = inject(ViewService);
    const injector = inject(Injector);
    effect(() => {
      if (this.startupDone || !this.settings.loaded() || !this.vault.registryLoaded()) {
        return;
      }
      this.startupDone = true;
      // Without a main folder (none yet, or it is missing) the session comes back all the same: it keeps what is typed.
      const hasMainFolder = this.vault.activeVaultPath() !== null;
      void (async () => {
        // The splash's activity line while the tabs come back.
        window.dreyApi?.reportStartupProgress?.({ label: 'Restoring session…', pct: 92 });
        const restored = await session.restore();
        // After the restore, so the OS-opened file lands active on top of it.
        // A launch that opened a file also skips the daily-note fallback --
        // that async open would otherwise land last and steal the focus.
        const openedFromOs = await externalOpen.onStartupSettled();
        // D-332: a tab he opened while the window came back keeps the front; read before Settings may reopen.
        const shownTabs = this.panes.allTabKeys();
        const openKeys = this.editor.openDocs().map((doc) => doc.key);
        // Removing the open workspace reloaded the window from Settings: it comes back open on the list (D-175).
        const reopen = workspaces.takeReopenSettings();
        if (reopen !== null) {
          this.settingsTab.open(reopen);
        }
        if (opensDailyNote({ restored, openedFromOs, shownTabs, openKeys, enabled: hasMainFolder && this.settings.dailyOpenOnStartup() })) {
          // Awaited so the window the splash hands over to already carries
          // the daily note instead of gaining it a beat later.
          await this.editor.openDailyNote(formatDate(new Date()));
        }
        // The layouts as they stand now are the saved ones until the owner saves another (D-6).
        if (hasMainFolder) {
          viewService.adoptBaselines();
        }
        history.resume();
        // Once the text is drawn: what is typed right after the start goes into the note that shows.
        afterNextRender(() => focusShownText(this.panes.focusedId()), { injector });
        // The splash handover: main shows the (hidden) main window and closes the splash.
        reportStartupReady();
      })();
    });

    // *Manage workspaces…* of the workspaces' menu: Settings is the shell's to open.
    effect(() => {
      if (workspaces.managing()) {
        workspaces.managing.set(false);
        untracked(() => this.settingsTab.open('vault'));
      }
    });

    // App-wide keyboard commands. Features register here the same way; the
    // titlebar menu bar invokes the same command ids.
    const keys = inject(KeybindingService);
    const i18n = inject(I18nService);
    // The user's chords (Settings → Keyboard shortcuts) — the
    // persisted config, never the Settings draft.
    effect(() => {
      keys.setOverrides(this.settings.config()?.keybindings.overrides ?? {});
    });
    // The system-wide chords of global commands (SDK 1.37, req-75 W5a).
    // The command registry lives in the renderer, so it pushes the chord
    // list to main and stores the registration answer for the shortcuts
    // page. Re-runs on every registry or override change — plugins
    // register late; a rejected sync just leaves the last answer in place.
    effect(() => {
      const chords = keys.globalChords();
      void window.dreyApi
        ?.syncGlobalShortcuts?.(chords)
        .then((statuses) => keys.setGlobalStatuses(statuses))
        .catch(() => undefined);
    });
    // A press arrives from main: the OS-level chord fired outside (or
    // over) the window — the command has no in-window binding, so it
    // runs exactly once.
    window.dreyApi?.onGlobalShortcut?.((id) => keys.run(id));
    // Which edge of the window the owner drags (req-742): main tells it at every step of a
    // resize, and the side docks give way in that order.
    window.dreyApi?.onWindowResizeSide?.((side) => this.dock.setResizeSide(side));
    keys.register({
      id: 'note.new',
      label: 'New note',
      keybinding: 'Mod+N',
      run: () => {
        if (!workspaces.askWhenMissing()) {
          this.editor.newUntitled();
        }
      },
    });
    keys.register({
      id: 'note.save',
      label: 'Save',
      keybinding: 'Mod+S',
      run: () => void this.editor.save(),
    });
    keys.register({
      id: 'note.saveAs',
      label: 'Save as…',
      keybinding: 'Mod+Shift+S',
      run: () => void this.editor.saveAs(),
    });
    keys.register({
      id: 'note.saveAll',
      label: 'Save all',
      keybinding: 'Mod+Alt+S',
      run: () => void this.editor.saveAll(),
    });
    keys.register({
      id: 'editor.toggleLineNumbers',
      label: 'Toggle line numbers',
      keybinding: 'Mod+G',
      run: () => this.editor.toggleLineNumbers(),
    });

    // The formatting eraser (M72, ADR-0070) -- the Google-Docs chord.
    // Acts on the surface the Edit menu's commands target (the last
    // focused CodeMirror view); on non-Markdown or unformatted text the
    // tree walk simply finds nothing and the key is a no-op.
    const editTarget = inject(EditTargetService);
    keys.register({
      id: 'editor.clearFormatting',
      label: 'Clear formatting',
      keybinding: 'Mod+\\',
      run: () => {
        const view = editTarget.view;
        if (view !== null) {
          eraseFormatting(view);
        }
      },
    });

    // The formatting strip's pin (req-41), for the keyboard and the
    // command palette: shows or hides the formatting toolbar (hidden, its
    // buttons are all in the meta bar's … menu, req-468). `Ctrl+F1` is the
    // Office chord for a ribbon; the strip is off unless pinned (req-728).
    const editorPrefs = inject(EditorPrefsService);
    keys.register({
      id: 'editor.toggleFormattingToolbar',
      label: 'Show or hide formatting toolbar',
      keybinding: 'Mod+F1',
      run: () => editorPrefs.toggleToolbar(),
    });

    // Back / forward through the session's document history (the titlebar
    // arrows, View menu, and the mouse side buttons). `ArrowLeft`/`ArrowRight`
    // spell out the `KeyboardEvent.key` ("arrowleft" after lower-casing);
    // this shadows CodeMirror's Alt+Arrow subword steps, accepted for the
    // browser-standard chord. The side buttons (XButton1/2) ride
    // `mouseButton` — VS Code-style, window-wide.
    keys.register({
      id: 'doc.back',
      label: 'Go back',
      keybinding: 'Alt+ArrowLeft',
      mouseButton: 3,
      run: () => void history.back(),
    });
    keys.register({
      id: 'doc.forward',
      label: 'Go forward',
      keybinding: 'Alt+ArrowRight',
      mouseButton: 4,
      run: () => void history.forward(),
    });

    // The keys round the open areas. After the next render: run from the palette, its dialog is gone by then.
    const focusRound = inject(FocusRoundService);
    const step = (direction: 1 | -1): void => void afterNextRender(() => focusRound.step(direction), { injector });
    keys.register({
      id: 'pane.focusNext',
      label: i18n.t('area.focus_next'),
      keybinding: 'F6',
      run: () => step(1),
    });
    keys.register({
      id: 'pane.focusPrev',
      label: i18n.t('area.focus_previous'),
      keybinding: 'Shift+F6',
      run: () => step(-1),
    });

    // Fold a whole side dock away (the titlebar toggles + View menu rows).
    keys.register({
      id: 'dock.toggleLeft',
      label: 'Toggle left dock',
      keybinding: 'Mod+B',
      run: () => this.dock.toggleSide('left'),
    });
    keys.register({
      id: 'dock.toggleRight',
      label: 'Toggle right dock',
      keybinding: 'Mod+Alt+B',
      run: () => this.dock.toggleSide('right'),
    });

    // OS fullscreen (the View menu's "Full screen" row shares the id). F11
    // must stay renderer-owned: the old native `togglefullscreen` menu role
    // swallowed the key in main before the command could see it.
    const windowChrome = inject(WindowChromeService);
    keys.register({
      id: 'window.toggleFullScreen',
      label: 'Toggle full screen',
      keybinding: 'F11',
      run: () => windowChrome.toggleFullScreen(),
    });

    // The one zoom of the app (req-475): the whole window, chrome and
    // content together, in Chromium's steps; the View menu rows share the
    // ids. Injecting the service also installs its Ctrl+wheel guard.
    const windowZoom = inject(WindowZoomService);
    keys.register({
      id: 'view.zoomIn',
      label: i18n.t('view.zoom.in'),
      keybinding: 'Mod++',
      alsoBound: ['Mod+=', 'Mod+Shift++'],
      run: () => windowZoom.zoomIn(),
    });
    keys.register({
      id: 'view.zoomOut',
      label: i18n.t('view.zoom.out'),
      keybinding: 'Mod+-',
      run: () => windowZoom.zoomOut(),
    });
    keys.register({
      id: 'view.zoomReset',
      label: i18n.t('view.zoom.reset'),
      keybinding: 'Mod+0',
      run: () => windowZoom.reset(),
    });

    // The band (req-763): one document to the left or right, pulled to the middle, at every width.
    keys.register({
      id: 'pager.focusPrevious',
      label: i18n.t('pager.focus_previous'),
      keybinding: 'Mod+Alt+ArrowLeft',
      run: () => this.pager.focusNeighbour(-1),
    });
    keys.register({
      id: 'pager.focusNext',
      label: i18n.t('pager.focus_next'),
      keybinding: 'Mod+Alt+ArrowRight',
      run: () => this.pager.focusNeighbour(1),
    });
    keys.register({
      id: 'pager.resize',
      label: i18n.t('pager.resize'),
      run: () => this.pager.lines.ask(),
    });
    const said = (reason: DivideReason | null): string | null => (reason === null ? null : i18n.t(DIVIDE_REASONS[reason]));
    keys.register({
      id: 'pager.divideRight',
      label: i18n.t('pager.divide_right'),
      keybinding: 'Alt+Shift++',
      alsoBound: ['Alt+Shift+=', 'Alt+Shift+*'],
      blocked: () => said(this.pager.divideReason('right')),
      run: () => this.pager.divideRight(),
    });
    keys.register({
      id: 'pager.divideDown',
      label: i18n.t('pager.divide_down'),
      keybinding: 'Alt+Shift+-',
      alsoBound: ['Alt+Shift+_'],
      blocked: () => said(this.pager.divideReason('down')),
      run: () => this.pager.divideDown(),
    });
    for (const { to, label, command, chord } of TAB_MOVES) {
      keys.register({
        id: command,
        label: i18n.t(label),
        keybinding: chord,
        blocked: () => said(this.pager.moveReason(to)),
        run: () => this.pager.moveTab(to),
      });
    }

    // Switch to a workspace by id (req-860: the status bar's *+1 in Website*); asked for none, it opens the list in Settings.
    keys.register({
      id: 'workspace.switch',
      label: i18n.t('workspace.switch.command'),
      run: (payload) => {
        const id = (payload as { readonly id?: unknown } | undefined)?.id;
        if (typeof id === 'string') {
          void workspaces.switchTo(id);
        } else {
          this.settingsTab.open('vault');
        }
      },
    });

    // New workspace… as a command, for a plugin's empty state (D-238, D-241).
    keys.register({
      id: 'workspace.new',
      label: i18n.t('workspace.new'),
      run: () => workspaces.creating.set(true),
    });

    const newPlugin = inject(NewPluginService);
    keys.register({
      id: 'plugin.new',
      label: i18n.t('new_plugin.menu'),
      run: () => newPlugin.open.set(true),
    });

    // Zen mode: the chrome-free writing view (titlebar, docks and status
    // bar out of the layout; View menu row shares the id). The chord is
    // the always-available exit -- the menu bar hides with the titlebar.
    const zen = inject(ZenService);
    keys.register({
      id: 'view.toggleZen',
      label: 'Toggle zen mode',
      keybinding: 'Mod+Alt+Z',
      run: () => zen.toggle(),
    });

    // The quick switcher / command palette (milestone 59): one overlay,
    // opened on its file list or -- with a leading `>` -- its command list.
    const palette = inject(PaletteService);
    keys.register({
      id: 'palette.files',
      label: 'Go to file…',
      keybinding: 'Mod+P',
      run: () => {
        if (!workspaces.askWhenMissing()) {
          palette.show('files');
        }
      },
    });
    keys.register({
      id: 'palette.commands',
      label: 'Command palette…',
      keybinding: 'Mod+Shift+P',
      run: () => palette.show('commands'),
    });

    // Actions that so far lived only in a menu row or a button -- registered
    // as commands so the palette can list them.
    keys.register({
      id: 'settings.open',
      label: 'Open settings',
      keybinding: 'Mod+,',
      // One tab: opening it again focuses it (board 7g, ADR-0010).
      // A caller may name the page (`{ category }`, a plugin's checkpoint "Adjust…").
      run: (payload) => {
        const category = (payload as { category?: unknown } | undefined)?.category;
        this.settingsTab.open(typeof category === 'string' ? category : undefined);
      },
    });
    keys.register({
      id: 'layout.reset',
      label: 'Reset layout',
      // The active view only, back to its own default (ADR-0089, req-297).
      run: () => viewService.resetActive(),
    });

    // Views (ADR-0089): Ctrl+1…9 jump to the nth view, "Switch view" steps
    // to the next one, and the current layout can be kept as a view.
    const views = inject(ViewService);
    for (let n = 1; n <= 9; n++) {
      keys.register({
        id: `view.switch.${n}`,
        label: `Switch to view ${n}`,
        keybinding: `Mod+${n}`,
        run: () => views.switchToIndex(n - 1),
      });
    }
    keys.register({ id: 'view.next', label: 'Switch view', run: () => views.switchToNext() });
    keys.register({ id: 'view.save', label: 'Save view', run: () => views.saveActive() });
    keys.register({ id: 'view.revert', label: 'Revert view', run: () => void views.revertActive() });
    keys.register({
      id: 'view.saveAs',
      label: 'Save current layout as a view…',
      run: () => views.openSavePrompt(),
    });
    keys.register({
      id: 'vault.refresh',
      label: 'Refresh folders',
      run: () => void this.vault.refresh({ force: true }),
    });
    keys.register({
      id: 'daily.today',
      label: 'Open today’s daily note',
      run: () => {
        if (!workspaces.askWhenMissing()) {
          void this.editor.openDailyNote(formatDate(new Date()));
        }
      },
    });
    keys.register({
      id: 'editor.toggleSource',
      label: 'Toggle source mode',
      run: () => {
        if (this.editor.activeKind() === 'text' && this.editor.isMarkdown(this.editor.activePath())) {
          this.editor.setViewMode(this.editor.viewMode() === 'source' ? 'live' : 'source');
        }
      },
    });
    keys.register({
      id: 'note.exportPdf',
      label: 'Export as PDF…',
      run: () => {
        if (this.editor.activeKind() === 'text' && this.editor.isMarkdown(this.editor.activePath())) {
          void this.editor.exportPdf();
        }
      },
    });
    keys.register({
      id: 'note.history',
      label: 'File history…',
      run: () => void this.fileHistory.show(),
    });

    // In-app help (ADR-0070): the bundled manual and the generated
    // shortcuts list, both read-only pinned tabs. F1 is the browser-age
    // help key and free in this app.
    const help = inject(HelpService);
    keys.register({
      id: 'help.manual',
      label: 'Open the user manual',
      keybinding: 'F1',
      run: () => void help.openManual(),
    });
    keys.register({
      id: 'help.shortcuts',
      label: 'Open the keyboard shortcuts',
      run: () => help.openShortcuts(),
    });

    // Startup mark (milestone 61): the first paint of the app shell —
    // everything before this line in the log was pre-paint cost. Also the
    // splash's "workspace" stage (milestone 62): the hidden window has
    // painted, the session follows.
    const startupLog = inject(LogService);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.watchLayoutSize(destroyRef);
      startupLog.record(
        'info',
        `[startup] renderer: shell painted +${Math.round(performance.now())}ms since navigation start`,
      );
      window.dreyApi?.reportStartupProgress?.({ label: 'Preparing workspace', pct: 85 });
    });
  }
}
