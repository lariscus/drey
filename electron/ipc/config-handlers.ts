import { ipcMain } from 'electron';
import {
  AppConfig,
  CaptureHotkeyStatus,
  GlobalChord,
  GlobalShortcutStatus,
  IPC_CHANNELS,
} from '../../shared/ipc-api';
import type { ConfigChange } from '../../shared/config/config-change';
import { chordToAccelerator } from '../../shared/keybindings';
import { AppConfigStore } from '../app-config';
import { CaptureHotkey } from '../capture-hotkey';
import { GlobalShortcuts } from '../global-shortcuts';
import { SpellcheckService } from '../spellcheck';
import type { AgentPlugins } from '../agent-plugins';

export interface ConfigHandlerDeps {
  appConfig: AppConfigStore;
  spellcheck: SpellcheckService;
  /** The manual refresh's round: the plugins' indexes and the window alike. */
  fullVaultRefresh: () => void;
  /** Opens / closes the localhost MCP HTTP endpoint to match the stored config. */
  syncMcpHttp: () => Promise<void>;
  /** Connects / drops the external MCP servers to match the stored config (ADR-0063). */
  syncMcpClients: () => void;
  /** *Always allow* for a server of a folder he connected, which is not in the config (ADR-0204). */
  agentPlugins: Pick<AgentPlugins, 'allow'>;
  /** Starts / stops the vault watcher to match the stored config (ADR-0045). */
  syncVaultWatcher: () => Promise<void>;
  /** Sets the window / taskbar icon that goes with the stored theme (req-42). */
  syncWindowIcon: () => void;
  /** The system-wide quick-capture hotkey. */
  captureHotkey: CaptureHotkey;
  /** The system-wide chords of global plugin commands (SDK 1.37, req-75 W5a). */
  globalShortcuts: GlobalShortcuts;
}

/** `config:get` / `config:change`, with the side effects a saved config triggers. */
export function registerConfigHandlers({
  appConfig,
  spellcheck,
  fullVaultRefresh,
  syncMcpHttp,
  syncMcpClients,
  agentPlugins,
  syncVaultWatcher,
  syncWindowIcon,
  captureHotkey,
  globalShortcuts,
}: ConfigHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.configGet, (): AppConfig => appConfig.get());
  ipcMain.handle(IPC_CHANNELS.captureHotkeyStatus, (): CaptureHotkeyStatus => captureHotkey.status());
  // The renderer pushes the global commands' chords; the quick-capture
  // accelerator is reserved, so the two can never fight over one combo.
  ipcMain.handle(
    IPC_CHANNELS.globalShortcutsSync,
    (_event, payload: unknown): GlobalShortcutStatus[] => {
      const chords = parseGlobalChords(payload);
      const captureChord = captureHotkey.status().chord;
      const reserved =
        captureChord === null
          ? []
          : [chordToAccelerator(captureChord)].filter(
              (accelerator): accelerator is string => accelerator !== null,
            );
      return globalShortcuts.sync(chords, reserved);
    },
  );
  ipcMain.handle(IPC_CHANNELS.configChange, async (_event, change: ConfigChange): Promise<AppConfig> => {
    const prevTemplates = appConfig.get().templates;
    const prevTheme = appConfig.get().appearance.theme;
    const prevSpellcheck = JSON.stringify(appConfig.get().spellcheck);
    const stored = appConfig.change(change);
    if (stored.appearance.theme !== prevTheme) {
      syncWindowIcon();
    }
    // A no-op unless the chord changed or the last registration failed.
    captureHotkey.sync(stored.keybindings.capture);
    // Only a changed spellcheck block drops the loaded dictionary: parsing it
    // again costs 0.45 s for German (D-164), and most saves touch other settings.
    if (JSON.stringify(stored.spellcheck) !== prevSpellcheck) {
      spellcheck.invalidate();
    }
    // The MCP block may have flipped -- open/close the HTTP endpoint to match.
    await syncMcpHttp();
    if (change.allowTool !== undefined) {
      await agentPlugins.allow(change.allowTool);
    }
    syncMcpClients();
    // The vault watch switch may have flipped -- start/stop to match.
    await syncVaultWatcher();
    // A changed templates or prompts folder shifts which files the plugins' indexes
    // exclude -- they rebuild from the vault-change event, and the window
    // reads its lists again from the push that goes with it.
    if (stored.templates.dir !== prevTemplates.dir || stored.templates.promptsDir !== prevTemplates.promptsDir) {
      fullVaultRefresh();
    }
    return appConfig.get(); // not `stored`: something else may have changed while the parts above followed
  });
}

/**
 * The `globalShortcutsSync` payload as `GlobalChord`s: an array of
 * `{ id: string, chord: string }`; anything else yields the empty list
 * (an unknown id simply registers nothing — the renderer owns the ids).
 */
function parseGlobalChords(payload: unknown): GlobalChord[] {
  if (!Array.isArray(payload)) {
    return [];
  }
  return payload.flatMap((entry): GlobalChord[] => {
    if (
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as { id?: unknown }).id === 'string' &&
      typeof (entry as { chord?: unknown }).chord === 'string'
    ) {
      return [{ id: (entry as { id: string }).id, chord: (entry as { chord: string }).chord }];
    }
    return [];
  });
}
