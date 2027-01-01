// i18n: catalog
import type { DreyPluginApi, PluginRendererModule } from '../../../shared/plugin-api/renderer';
import type { DataEvent, ExitEvent, TerminalProfile } from '../shared/protocol';
import { registerFilesMenu } from './files-menu';
import { registerTerminalSettings } from './settings/terminal-settings';
import { chooseStartFolder, restoredFolder } from './start-folder';
import { TerminalPanel } from './terminal-panel';
import { registerTypeCommand } from './type-command';

/**
 * The terminal plugin's renderer (req-601b): one *Terminal*
 * dock panel, by default in the bottom dock, whose sessions are its tabs
 * and whose tabs split into panes. xterm.js comes from the base seam
 * `api.ui.terminal`; the shells run in req-601a's PTY host behind the
 * plugin's main.
 */
export const TERMINAL_WIDGET_ID = 'terminal';

let endPanel: () => void = () => undefined;

const plugin: PluginRendererModule = {
  activate(api: DreyPluginApi) {
    // Asked fresh each time: main keeps what it detected, Settings → Terminal may have changed the choices.
    const panel = new TerminalPanel(api, {
      widgetId: TERMINAL_WIDGET_ID,
      profiles: () => api.backend.invoke('profiles', null) as Promise<readonly TerminalProfile[]>,
      startFolder: async () => chooseStartFolder(await api.vault.listVaults()),
      restoredFolders: async () => {
        const vaults = await api.vault.listVaults();
        return (saved) => restoredFolder(saved, vaults);
      },
    });

    endPanel = () => panel.dispose();
    // Another workspace starts the page over; the terminals run on for the return (ADR-0149). Nothing to ask.
    api.ui.registerLeaveGuard(async () => {
      await panel.handOver().catch(() => undefined);
      return true;
    });

    registerTerminalSettings(api, { appearanceChanged: (appearance) => panel.applyAppearance(appearance) });

    api.backend.on('data', (data) => panel.router.data(data as DataEvent));
    api.backend.on('exit', (data) => panel.router.exit(data as ExitEvent));
    api.backend.on('found', () => void panel.takeFound());

    api.ui.registerWidget({
      id: TERMINAL_WIDGET_ID,
      title: api.i18n.t('terminal.doc.title'),
      icon: 'terminal',
      defaultDock: 'bottom',
      defaultOpen: true,
      defaultFlex: 100,
      flush: true,
      headerTitle: (el) => panel.header.mountTitle(el),
      headerActions: (el) => panel.header.mountActions(el),
      mount: (el) => panel.mount(el),
    });

    api.commands.register({
      id: 'terminal.new',
      label: api.i18n.t('terminal.cmd.new'),
      keybinding: 'Mod+Shift+`',
      run: () => void panel.newTerminal(),
    });
    api.commands.register({
      id: 'terminal.newWithProfile',
      label: api.i18n.t('terminal.cmd.new_with_profile'),
      keybinding: 'Mod+Shift+Alt+`',
      run: () => void panel.pickProfile(null),
    });
    // req-988 (SDK 1.177): another plugin hands a command run of this window to the panel.
    api.commands.register({
      id: 'terminal.takeRun',
      label: api.i18n.t('terminal.cmd.take_run'),
      hidden: true,
      run: (payload) => {
        const runId = (payload as { runId?: unknown } | undefined)?.runId;
        if (typeof runId === 'string' && runId !== '') {
          void panel.takeRun(runId);
        }
      },
    });
    registerTypeCommand(api, panel);
    registerFilesMenu(api, panel);
    api.ui.registerMenuContributions([
      { menu: 'file', label: api.i18n.t('terminal.cmd.new'), commandId: 'terminal.new' },
    ]);
  },

  /** Switched off in Settings: its shells end, those of the other workspaces too. */
  deactivate() {
    endPanel();
    endPanel = () => undefined;
  },
};

export default plugin;
