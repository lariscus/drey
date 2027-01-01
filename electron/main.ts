import { app, dialog, globalShortcut, ipcMain, Menu, session } from 'electron';
import * as fs from 'node:fs';
import { IPC_CHANNELS, type StartupProgressReport } from '../shared/ipc-api';
import { i18n, silentMissingKey } from '../shared/i18n';
import { openTargetOf, type ServiceOpenTarget } from '../shared/service-open';
import type { LostSecrets } from './app-config';
import {
  rendererDevServerUrl,
  rendererDistDir,
  rendererOrigin,
  stdioBridgePath,
  windowIconFor,
  windowIconPath,
} from './app-paths';
import { registerPrivilegedSchemes, registerProtocolHandlers } from './app-protocols';
import { buildAppServices, syncMcpHttpTransport, type AppServices } from './app-services';
import { ClientCertificateDoor } from './client-certificates';
import { CaptureHotkey } from './capture-hotkey';
import { DayEntryWriter, QuickCapture, slipTags } from './quick-capture';
import { pinChromiumLanguage } from './chromium-language';
import { GlobalShortcuts } from './global-shortcuts';
import type { DailyNoteManager } from './daily-note';
import { ExternalFileGate, extractOpenPaths } from './external-open';
import { QUIT_WAITS_MS, lastSteps } from './last-steps';
import { endRunningClis } from './llm';
import { QuitWait } from './quit-wait';
import { installMainProcessLogging, logLine } from './logger';
import { registerIpcHandlers, ExitBridge, McpWriteBridge, OpenDocsBridge, ToolApprovalBridge, registerLiveHandlers, restartThrough } from './ipc';
import { MainWindowHost } from './main-window';
import { PagePermissions } from './page-permissions';
import { watchSessionEnd } from './session-end';
import { buildApplicationMenu } from './menu';
import { SplashController } from './splash';
import { createFileListClipboard, SystemClipboardCopier } from './system-clipboard';
import {
  reportBrokenMoves,
  reportLostSecrets,
  reportDevelopmentStandIns,
  reportMainProcessError,
  reportUnreadableConfigFiles,
  reportUnreadWorkspaces,
} from './startup-reports';
import { developmentStandIns } from './development-stand-ins';
import { traceGitProcesses, traceIpcHandlers } from './perf-trace';
import { brokenMoves } from './staged-moves';
import { startupMark } from './startup-timing';
import { identifyToTiles } from './map-tiles';
import { installSystemFetch } from './system-fetch';
import { unreadWorkspaceList, unreadableFiles } from './unreadable-files';
import { PluginDialogs } from './plugin-host';
import { serviceQuitGuard } from './service';
import { LiveBuilds } from './live/live-builds';
import { LiveReady } from './live/live-ready';
import { canInstallOwn, settleOwnVersions, unreadNotes } from './own-versions';

/**
 * The main process's entry point and composition root: it decides *when*
 * things happen. What exists is built in `app-services.ts`; the window and
 * its exit prompt are `main-window.ts`; the custom schemes are
 * `app-protocols.ts`.
 */

/**
 * What `scripts/dev-electron.mjs` sends over the child-process channel
 * when it has rebuilt `dist-electron/` and wants this (now stale) process
 * replaced. Keep in step with the constant there.
 */
const DEV_RESTART_MESSAGE = 'drey-dev:restart';

/**
 * Dev only: quits when the dev launcher asks. `app.quit()` is the ordinary
 * quit, so unsaved tabs raise the exit prompt; the launcher starts the new
 * build once this process is gone. Without a dev server URL, or when not
 * started by the launcher (no channel), nothing listens.
 */
function listenForDevRestart(): void {
  if (!rendererDevServerUrl || typeof process.send !== 'function') {
    return;
  }
  process.on('message', (message: unknown) => {
    if (message === DEV_RESTART_MESSAGE) {
      logLine('[main/dev] restart requested by the dev launcher');
      app.quit();
    }
  });
}

// Electron wants privileged schemes declared at module load, before `ready`.
registerPrivilegedSchemes();

// req-474 (owner, 2026-11-23, board `editor-reading`): text is anti-aliased in
// greyscale, not with ClearType's coloured subpixels, which fringe on the dark
// surfaces. A Chromium switch, so it must be set before `ready`.
app.commandLine.appendSwitch('disable-lcd-text');

// D-126: Chromium's own strings (PDF toolbar, error pages) are English, whatever the OS language.
pinChromiumLanguage(app);

// The catalog's missing-key report (ADR-0091): once per key into the field
// log while developing; a packaged app shows the key and stays quiet.
i18n.setMissingKeyReporter(
  app.isPackaged ? silentMissingKey : (key) => logLine(`[main/i18n] no message for "${key}"`),
);

/**
 * Live builds (req-1012): a build the live launcher started knows its live home, offers the next gated
 * build and reports itself ready once its window shows and its plugins are loaded.
 */
const liveBuilds = new LiveBuilds({ env: process.env, appPath: app.getAppPath(), execPath: process.execPath, log: (line) => console.warn(line) });
const liveReady = new LiveReady(
  liveBuilds.home !== null && liveBuilds.build !== null ? { home: liveBuilds.home, build: liveBuilds.build } : null,
  () => app.getPath('userData'),
);

/** Everything `whenReady` built; null before, and when startup failed early. */
let services: AppServices | null = null;

/** What a clicked notification of Drey Service opens, until there are plugins to ask; the last click counts. */
let openAtStart: ServiceOpenTarget | null = null;

function openForNotification(argv: readonly string[]): void {
  const target = openTargetOf(argv);
  if (target !== null && services !== null) {
    void services.pluginHost.openRequested(target);
  } else if (target !== null) {
    openAtStart = target;
  }
}

/** The slip the quick-capture key opens; null until startup has built it. */
let quickCapture: QuickCapture | null = null;

/** Module-scope handle so the `will-quit` listener can drop the splash. */
let splashForShutdown: SplashController | null = null;


/** Tells why the last change of versions did not come about, keeps what runs once *My versions* is chosen, and notes the names of changed settings. */
async function followOwnVersions({ appConfig }: AppServices, { versions }: NonNullable<AppServices['ownVersions']>, shown: Promise<void>): Promise<void> {
  const chosen = (): boolean => appConfig.get().updates.channel === 'own';
  const failed = (error: unknown): void => logLine(`[own versions] ${String(error)}`);
  let begun = chosen();
  appConfig.onChange(() => {
    if (chosen()) {
      void (begun ? versions.noteChanged() : versions.begin()).catch(failed);
    }
    begun = chosen();
  });
  let unread: string | null = null;
  if (begun) {
    await versions.begin().then(() => versions.noteChanged()).catch((error: unknown) => {
      failed(error);
      unread = unreadNotes(error);
    });
  }
  const problem = unread === null ? await versions.takeProblem() : { text: unread, partly: true };
  await shown;
  if (problem !== null) {
    const title = unread !== null ? 'own_versions.problem.resting' : problem.partly ? 'own_versions.problem.partly' : 'own_versions.problem.title';
    const box = { type: 'warning' as const, title: 'Drey', message: i18n.t(title), detail: problem.text, buttons: ['OK'], noLink: true };
    const owner = mainWindow.current;
    await (owner === null ? dialog.showMessageBox(box) : dialog.showMessageBox(owner, box));
  }
}

/** The question about the work that would end with Drey Service; false keeps Drey open. */
function askBeforeServiceEnds({ dreyService }: AppServices): Promise<boolean> {
  return serviceQuitGuard({
    outlives: async () => (await dreyService.preferences.read()).enabled,
    keepOn: () => dreyService.keepOn(QUIT_WAITS_MS),
    work: () => dreyService.workAtQuit(QUIT_WAITS_MS),
    endWork: () => dreyService.endWork(),
    endIdle: () => dreyService.endIdle(),
    leave: () => dreyService.leaveWithDrey(),
    ask: (options) => new PluginDialogs(() => mainWindow.current).ask(options),
    t: (key, params) => i18n.t(key, params),
    log: (message) => logLine(message),
  })();
}

/** Before an update is installed Drey Service is made ready for it. One that is not this installation's stays, as at any quit. */
async function askBeforeInstall(nextService: string | null): Promise<boolean> {
  if (services === null) {
    return true;
  }
  const end = await services.dreyService.update.makeReady({
    ask: (options, over) => new PluginDialogs(() => mainWindow.current).ask(options, over),
    t: (key, params) => i18n.t(key, params),
  }, nextService);
  return end === 'other' ? askBeforeServiceEnds(services) : end !== 'cancelled';
}

/**
 * The main<->renderer bridge for the save-before-exit prompt (bug-5). The
 * renderer owns the dirty-document registry, so a close just asks it.
 */
const exitBridge: ExitBridge = new ExitBridge(() => mainWindow.current);

/** What the pages of Drey's own windows may ask of Chromium (ADR-0182). */
const pagePermissions: PagePermissions = new PagePermissions(rendererOrigin, () => mainWindow.current?.webContents ?? null);

const mainWindow: MainWindowHost = new MainWindowHost({
  exitBridge,
  onCreated: (window) => {
    pagePermissions.follow(window.webContents);
    watchSessionEnd(window, () => {
      services?.sessionBackups.finishWrites();
      quickCapture?.finishWrites();
    });
    // The slip is a window too: left alone, it would keep Drey running without its main window.
    window.once('closed', () => quickCapture?.dispose());
    services?.pluginHost.notifyMainWindowCreated(window);
  },
  quitGuards: async () => services === null || services.pluginHost.runQuitGuards(),
  serviceGuard: async () => services === null || askBeforeServiceEnds(services),
});

/**
 * The main<->renderer bridge for confirming an MCP `vault_write` (ADR-0021). Backs both the `VaultTools` confirmation callback and the
 * `mcp:write-decision` IPC handler.
 */
const mcpWriteBridge = new McpWriteBridge(() => mainWindow.current);
/** The same pattern for one external tool call's approval (ADR-0063). */
const toolApprovalBridge = new ToolApprovalBridge(() => mainWindow.current);
/** What the vault tools ask the editor about its open tabs (ADR-0071). */
const openDocsBridge = new OpenDocsBridge(() => mainWindow.current);

/**
 * Files the OS hands to Drey (Explorer "Open with" / a default-program
 * association, ADR-0054). Module-level because a `second-instance` can fire
 * before `whenReady` has built the vault manager -- the gate queues until
 * the renderer pulls, and reads the registry lazily at classification time.
 */
const externalFiles = new ExternalFileGate(
  () => services?.vaultManager.listVaults() ?? [],
  (requests) => mainWindow.current?.webContents.send(IPC_CHANNELS.externalOpenRequest, requests),
);

/**
 * The link on the quick-capture slip: bring the main window forward and tell
 * the renderer to open today's daily note (created from `templates/daily.md`
 * if needed) at a fresh time heading. The window is raised first so that even
 * the failure case (no vault selected) surfaces -- the sidebar already shows
 * "no vault".
 */
async function openTodayDailyNote(dailyNotes: DailyNoteManager): Promise<void> {
  const window = mainWindow.current;
  if (!window || !mainWindow.raise()) {
    return;
  }

  try {
    const note = await dailyNotes.ensureTodayNote();
    window.webContents.send(IPC_CHANNELS.dailyOpen, note.path, note.vaultId);
  } catch (err) {
    // No vault active / vault folder gone. A renderer-side toast can come
    // later; for now the raised window + sidebar state is the feedback.
    console.warn(`Quick-capture: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// A second launch would leave the user with a dead quick-capture hotkey
// (the registration below degrades to a warning) and no window. Refuse
// it; focus the running window instead. `DREY_MULTI_INSTANCE=1` (set by
// `dev.ps1 -Multi`) is the dev escape hatch: parallel checkouts run side
// by side sharing this userData's settings -- the lock holder keeps the
// hotkey and the Explorer file-open pushes.
const allowMultiInstance = process.env['DREY_MULTI_INSTANCE'] === '1';
if (!app.requestSingleInstanceLock() && !allowMultiInstance) {
  app.quit();
} else {
  // Before any window and any request, and whether or not a plugin comes to answer.
  const certificates = new ClientCertificateDoor();
  certificates.listen();
  installMainProcessLogging((err) => reportMainProcessError(err, mainWindow.current));
  // The launch's own files (`drey.exe notes.md`, an Explorer double-click on
  // a cold start); the renderer pulls them once it has finished starting.
  externalFiles.enqueue(
    extractOpenPaths(process.argv, { isPackaged: app.isPackaged, cwd: process.cwd() }),
  );
  openForNotification(process.argv);
  app.on('second-instance', (_event, argv, workingDirectory) => {
    // A double-click while Drey runs: same window, the file arrives as a push.
    externalFiles.enqueue(
      extractOpenPaths(argv, { isPackaged: app.isPackaged, cwd: workingDirectory }),
    );
    mainWindow.raise();
    openForNotification(argv);
  });

  // Windows shows a toast (`ui.notify`, req-64) only for an app with a
  // user model id: the installer's shortcut carries electron-builder's
  // appId; an unpackaged dev run uses the executable path, Electron's
  // documented dev convention.
  if (process.platform === 'win32') {
    app.setAppUserModelId(app.isPackaged ? 'de.lariscus.drey' : process.execPath);
  }

  app.whenReady().then(async () => {
    pagePermissions.guard(session.defaultSession);
    identifyToTiles(session.defaultSession, app.getVersion());
    installSystemFetch();
    startupMark('Electron app ready');
    // D-161: the debug-only work tracer (`DREY_PERF_TRACE=1`); no-ops otherwise.
    traceIpcHandlers(ipcMain);
    traceGitProcesses();

    // The startup splash (milestone 62): shown before anything
    // heavy, closed at the handover below. Every later stage — main's and
    // the renderer's — feeds its bar + activity line.
    const splash = new SplashController({
      rendererDistDir,
      // `|| null`: an EMPTY DREY_RENDERER_URL (the e2e fixtures force it)
      // must take the packaged `app://` path, not a relative dev URL.
      rendererDevServerUrl: rendererDevServerUrl || null,
      iconPath: fs.existsSync(windowIconPath) ? windowIconPath : null,
    });
    splashForShutdown = splash;
    splash.create();
    splash.progress('Starting…', 3, app.getVersion());

    /**
     * The hidden-until-ready handover: show the main window, then close
     * the splash a beat later (the brief overlap hides the swap). One-
     * shot; the fail-open timers below reach it too, so a splash can
     * never trap the app behind a ready signal that never comes.
     */
    let splashHandoverDone = false;
    let lostSecrets: LostSecrets | null = null;
    let absoluteSplashFailOpen: NodeJS.Timeout | undefined;
    let loadSplashFailOpen: NodeJS.Timeout | undefined;
    let windowShown = (): void => undefined;
    /** A question asked before would hang on a window nobody sees. */
    const shown = new Promise<void>((resolve) => (windowShown = resolve));
    const splashHandover = (): void => {
      if (splashHandoverDone) {
        return;
      }
      splashHandoverDone = true;
      clearTimeout(absoluteSplashFailOpen);
      clearTimeout(loadSplashFailOpen);
      mainWindow.current?.show();
      windowShown();
      setTimeout(() => splash.close(), 120);
      // What this start met so far, and from now on a plugin's settings file as soon as it is met.
      unreadableFiles.listen((problems) => reportUnreadableConfigFiles(problems, mainWindow.current));
      brokenMoves.listen((moves) => reportBrokenMoves(moves, mainWindow.current));
      unreadWorkspaceList.listen(([problem]) => reportUnreadWorkspaces(problem, mainWindow.current));
      developmentStandIns.listen((found) => found.forEach((standIns) => reportDevelopmentStandIns(standIns, mainWindow.current)));
      reportLostSecrets(lostSecrets, mainWindow.current);
      startupMark('workspace ready — main window shown, splash closing');
    };
    // Fail-open 1: nothing (not even the main window's page) loaded in
    // 30 s — show whatever there is and drop the splash.
    const watchSplash = (): void => {
      absoluteSplashFailOpen = setTimeout(() => {
        if (!splashHandoverDone) {
          logLine('[startup] splash fail-open: 30 s absolute timer fired');
        }
        splashHandover();
      }, 30_000);
    };
    // Renderer-fed stages while the splash is up (fire-and-forget sends).
    ipcMain.on(IPC_CHANNELS.startupProgress, (_event, report: StartupProgressReport) => {
      if (splashHandoverDone || report === null || typeof report !== 'object') {
        return;
      }
      if (typeof report.label === 'string' && typeof report.pct === 'number') {
        splash.progress(report.label, report.pct);
      }
    });
    ipcMain.on(IPC_CHANNELS.startupReady, () => {
      splashHandover();
      liveReady.rendererReady();
      void services?.ownVersions?.report.ready('window');
    });

    // The last part of an exchange of versions, before anything reads the settings or a plugin (ADR-0165).
    // It may ask, and the splash is the only window meanwhile: the fail-open would close it, and Drey with it.
    if (canInstallOwn() && app.hasSingleInstanceLock() && (await settleOwnVersions()) === 'underway') {
      splashHandoverDone = true;
      await dialog.showMessageBox({ type: 'info', title: 'Drey', message: i18n.t('own_versions.box.underway'), buttons: ['OK'], noLink: true });
      splash.close(); // the last window: closed before the message, it would end Drey without it
      app.quit();
      return;
    }
    watchSplash();

    const restart = restartThrough((step) => mainWindow.quitThen(step));
    const built = buildAppServices({
      getMainWindow: () => mainWindow.current,
      restart,
      quitToInstall: (step, nextService) => mainWindow.quitThen(step, () => askBeforeInstall(nextService)),
      mcpWriteBridge,
      toolApprovalBridge,
      openDocsBridge,
      certificates,
      servedReadOnly: (absolutePath) => externalFiles.servedReadOnly(absolutePath),
      onPluginActivated: ({ id, name, ok, ms, index, total }) => {
        liveReady.pluginActivated(id, ok);
        logLine(
          `[startup] plugin "${id}" ${ok ? 'activated' : 'FAILED'} in ${Math.round(ms)}ms`,
        );
        // The splash band for plugin activation (milestone 62): 15–60 %,
        // one step per main entry, named for the user.
        splash.progress(`Loading plugin ${name}`, 15 + (45 * index) / total);
      },
    });
    services = built;
    // req-725: an out-of-vault file a plugin routes (a ticket of a dricket checkout) opens and saves through the gate.
    externalFiles.useDocumentRoutes(built.documentRoutes);
    // req-725: a file outside the vaults saves guarded; an overwrite keeps the replaced text as a local version.
    externalFiles.useHistory(built.noteHistory);
    externalFiles.useLocks(built.noteLocks);
    externalFiles.useOtherVaults(() => built.vaultManager.listOtherVaults());
    const {
      appConfig,
      vaultManager,
      vaultAnnouncer,
      vaultWatcher,
      dailyNotes,
      llm,
      llmDebug,
      modelSources,
      mcpHttp,
      mcpClients,
      webTabs,
      blockedSites,
      pluginHost,
    } = built;
    lostSecrets = appConfig.lostSecrets;
    startupMark('base services + plugin host constructed');
    splash.progress('Loading settings', 10);

    // Push each new debug entry to the renderer so the LLM settings pane
    // updates live while a request is in flight.
    llmDebug.onEntry((entry) => {
      mainWindow.current?.webContents.send(IPC_CHANNELS.llmDebugEntry, entry);
    });

    // Push the active provider's capabilities after every config write -- a
    // provider switch changes them, and plugins cache them for
    // synchronously-readable UI gating (the ocr plugin's menu row).
    const tellCapabilities = (): void => {
      try {
        mainWindow.current?.webContents.send(
          IPC_CHANNELS.llmCapabilitiesChanged,
          llm.capabilities(),
        );
      } catch {
        // Unrouted provider id -- capabilities are meaningless until the
        // config is fixed; the next successful write re-pushes.
      }
    };
    appConfig.onChange(() => {
      mainWindow.current?.webContents.send(IPC_CHANNELS.configChanged);
      tellCapabilities();
    });
    // ADR-0211: a plugin's models came, went or changed.
    modelSources.onChange(tellCapabilities);

    registerProtocolHandlers(vaultManager, pluginHost, built.pictures.maker);
    // The quick-capture key: it opens a slip over whatever program is in front and leaves the main window where it
    // is. Its chord is the user's (`keybindings.capture`); registered below once the startup round is through.
    const dayEntries = new DayEntryWriter({
      days: dailyNotes,
      vault: vaultManager,
      notes: built.noteManager,
      tabs: openDocsBridge,
      announce: (changes) => vaultAnnouncer.announceExternal(changes),
    });
    const capture = new QuickCapture({
      entries: dayEntries,
      config: () => appConfig.get(),
      openNote: () => void openTodayDailyNote(dailyNotes),
      tags: slipTags(pluginHost),
    });
    quickCapture = capture;
    const captureHotkey = new CaptureHotkey(() => capture.open());
    // The system-wide chords of GLOBAL plugin commands (SDK 1.37,
    // req-75 W5a): the renderer pushes the list — it owns the command
    // registry — and a press raises the window (the same owner call as
    // quick capture) and sends the id back, where the command
    // runs. It has no in-window binding, so it fires exactly once.
    const globalShortcuts = new GlobalShortcuts((id) => {
      const window = mainWindow.current;
      if (!window || !mainWindow.raise()) {
        return;
      }
      window.webContents.send(IPC_CHANNELS.globalShortcutPress, id);
    });
    registerIpcHandlers({
      getMainWindow: () => mainWindow.current,
      pagePermissions,
      restart,
      sessionBackups: built.sessionBackups,
      noteHistory: built.noteHistory,
      changeSteps: built.changeSteps,
      skills: built.skills,
      agentPlugins: built.agentPlugins,
      memoryPage: built.memoryPage,
      vaultManager,
      workspaces: built.workspaces,
      dailyNotes,
      topicPages: built.topicPages,
      dayEntries,
      noteManager: built.noteManager,
      appConfig,
      llm,
      llmTasks: built.llmTasks,
      llmDebug,
      modelSources,
      turnProfiles: built.turnProfiles,
      spellcheck: built.spellcheck,
      judgeNote: built.judgeNote,
      plantuml: built.plantuml,
      budgets: built.budgets,
      dreyService: built.dreyService,
      conversationTurns: built.conversationTurns,
      conversationChats: built.conversationChats,
      systemClipboard: new SystemClipboardCopier(vaultManager, createFileListClipboard()),
      mcpHttp,
      mcpWriteBridge,
      mcpClients,
      webTabs,
      blockedSites,
      toolApprovalBridge,
      openDocsBridge,
      syncMcpClients: () => void built.syncToolServers(),
      exitBridge,
      externalFiles,
      stdioBridgePath,
      syncMcpHttp: () => syncMcpHttpTransport(mcpHttp, appConfig),
      syncVaultWatcher: () => vaultWatcher.syncFromConfig(),
      syncWindowIcon: () => {
        const icon = windowIconFor(appConfig.get().appearance.theme);
        const window = mainWindow.current;
        if (icon !== null && window !== null && !window.isDestroyed()) {
          window.setIcon(icon);
        }
      },
      captureHotkey,
      globalShortcuts,
      fullVaultRefresh: (force) => vaultAnnouncer.announceFullRefresh(undefined, force),
      announceVaultChange: (changes) => vaultAnnouncer.announceExternal(changes),
      pluginHost,
      pluginInstaller: built.pluginInstaller,
      offeredPlugins: built.offeredPlugins.plugins,
      pluginProjects: built.pluginProjects,
      updateService: built.updateService,
    });
    registerLiveHandlers(liveBuilds);
    // The File/Edit/Selection/View menus are drawn by the renderer titlebar
    // now. Keep a native menu only on macOS, where the menu bar
    // belongs to the system and its accelerators are expected there.
    Menu.setApplicationMenu(process.platform === 'darwin' ? buildApplicationMenu() : null);
    const uiScaleFactor = (): number => appConfig.get().appearance.zoom;
    startupMark('protocols + IPC registered');

    // Window-first startup (milestone 61): the discovery+activation round
    // starts here and runs while the window below loads the renderer —
    // the renderer's JS parse used to wait for it serially. The gated
    // handlers make the overlap safe; `discoverAndActivate()` assigns its
    // completion promise synchronously, before the window exists.
    // Since milestone 62 the window is HIDDEN until the renderer reports
    // ready: the user sees the splash instead of a blank dark
    // frame during the parse.
    const activation = pluginHost.discoverAndActivate();
    if (openAtStart !== null) {
      void pluginHost.openRequested(openAtStart);
    }
    const bootWindow = mainWindow.create(uiScaleFactor, {
      hiddenUntilReady: true,
      themeId: appConfig.get().appearance.theme,
    });
    splash.progress('Starting the interface', 68);
    startupMark('main window created (plugin activation running)');

    // Fail-open 2: the page loaded but "ready" never arrived within 15 s
    // (a crashed or wedged renderer must not leave the splash up).
    bootWindow.webContents.once('did-finish-load', () => {
      loadSplashFailOpen = setTimeout(() => {
        if (!splashHandoverDone) {
          logLine('[startup] splash fail-open: ready signal missing 15 s after page load');
        }
        splashHandover();
      }, 15_000);
    });
    // A renderer that died shows whatever there is and drops the splash;
    // a closed main window takes the splash with it (it must never be the
    // last window standing — `window-all-closed` would never fire).
    bootWindow.webContents.once('render-process-gone', () => splashHandover());
    bootWindow.once('closed', () => splash.close());

    await activation;
    startupMark('plugin activation finished');
    liveReady.activationDone();
    void built.ownVersions?.report.ready('plugins');
    void built.dreyService.settled().then(() => built.ownVersions?.report.ready('service'));
    if (built.ownVersions !== null) {
      void followOwnVersions(built, built.ownVersions, shown).catch((error: unknown) => logLine(`[own versions] ${String(error)}`));
    }
    void built.dreyService.pluginsStarted({
      pluginsUp: () => pluginHost.allUp,
      ownsUserData: app.hasSingleInstanceLock(),
      pluginOf: (entry) => pluginHost.pluginOfPart(entry),
      ask: async (options) => {
        await shown;
        return new PluginDialogs(() => mainWindow.current).ask(options);
      },
      t: (key, params) => i18n.t(key, params),
    });

    // No boot index round from main anymore (milestone 61): the
    // renderer's boot `vault:refresh` (VaultService's constructor) runs
    // the identical full announcer round — plugin index rebuilds plus the
    // `vault:changed` push — and that handler awaits `activationDone()`,
    // so the round always lands on fully registered plugin hooks. One
    // round instead of two, and it no longer contends with the renderer
    // bundle fetches.

    await syncMcpHttpTransport(mcpHttp, appConfig);
    await built.agentPlugins.ready;
    void built.syncToolServers();
    // Start watching if the stored config enables it (ADR-0045).
    await vaultWatcher.syncFromConfig();
    startupMark('MCP transport + vault watcher synced');

    captureHotkey.sync(appConfig.get().keybindings.capture);

    // The startup update check (milestone 82, ADR-0074): one quiet look
    // at the GitHub releases once the workspace is up — never during
    // boot, never in dev (the service is inert unpackaged), and a failed
    // check stays in the log.
    const lookForPlugins = (): void => {
      if (built.offeredPlugins.atStart && appConfig.get().updates.checkOnStartup) {
        void built.offeredPlugins.plugins.look();
      }
    };
    setTimeout(() => {
      void built.updateService.runStartupCheck();
      lookForPlugins();
    }, 10_000);
    // The first start offers the publisher's plugins in its empty window, which the first folder ends.
    if (vaultManager.listVaults().length === 0) {
      lookForPlugins();
    }

    app.on('activate', () => {
      // `mainWindow`, not `getAllWindows().length`: the splash also is a
      // window, and it is no reason to skip recreating the main one.
      if (mainWindow.isGone) {
        mainWindow.create(uiScaleFactor, { themeId: appConfig.get().appearance.theme });
      }
    });
    listenForDevRestart();
    startupMark('main-process startup complete');
  }).catch((err: unknown) => {
    // A startup step threw: without this the app would sit there with no
    // window and only a log line.
    logLine(`[main/startup] ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
    reportMainProcessError(
      err instanceof Error ? err : new Error(String(err)),
      mainWindow.current,
    );
  });

  // An app-level quit with the window still open goes through the
  // save-before-exit prompt first.
  app.on('before-quit', (event) => mainWindow.interceptQuit(event));

  const quitWait = new QuitWait(() => lastSteps({ services, endRunningClis, shortcuts: globalShortcut, splash: splashForShutdown }), () => app.quit());
  app.on('will-quit', (event) => quitWait.willQuit(event));

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
