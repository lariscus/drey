import type { DreyPluginApi, NotifyRequest, PluginRendererModule } from '../../../shared/plugin-api/renderer';
import { openFileHistory } from './dialog-file-history.js';
import { openStashList } from './dialog-stashes.js';
import { createSourceControlWidget } from './panel.js';
import { filesMenu, showBranches } from './files-rows.js';
import { closeBranchMenu, openBranchPicker } from './picker-branch.js';
import { createRepoCommands } from './repo-commands.js';
import { createRepoSession } from './repo-session.js';
import { createGitSettingsPage } from './settings-page.js';

/**
 * The Git plugin's renderer (milestone 65, ADR-0065): the "Source control"
 * dock panel and the Files-panel decorations. All git work happens in the
 * plugin's main entry; this side shows the pushed state, asks before
 * anything that can lose text, and hands the status to the Files panel
 * (`api.ui.setFileDecorations`).
 *
 * The panel shows ONE repository: the vault of the focused document when
 * that vault is a Git repository, otherwise the last one shown.
 *
 * This file only wires the parts: the state (`repo-session.ts`), the
 * commands (`repo-commands.ts`), the widget (`panel.ts`) and the dialogs.
 */

/** Removes the listeners `activate` installed. */
let cleanup: (() => void) | null = null;

const plugin: PluginRendererModule = {
  async activate(api: DreyPluginApi) {
    const session = createRepoSession(api);
    const commands = createRepoCommands(api, session);
    const stops = [
      session.watch(),
      showBranches(api, session),
      closeBranchMenu,
      api.backend.on('pipeline-over', (news) => void api.ui.notify(news as NotifyRequest)),
      api.backend.on('pipeline-open', (url) => void api.links.openExternal(String(url))),
    ];
    cleanup = () => stops.forEach((stop) => stop());
    api.files.registerContextMenuItems((target) => filesMenu(api, session, commands, target));

    api.commands.register({
      id: 'git.commit',
      label: api.i18n.t('git.command.commit'),
      run: () => void commands.commit(),
    });
    api.commands.register({
      id: 'git.commitAndPush',
      label: api.i18n.t('git.command.commit_and_push'),
      run: () => void commands.commit(true),
    });
    api.commands.register({
      id: 'git.merge',
      label: api.i18n.t('git.command.merge'),
      run: () => void openBranchPicker(api, session, commands, 'merge'),
    });
    api.commands.register({
      id: 'git.stash',
      label: api.i18n.t('git.command.stash'),
      run: () => void commands.stashChanges(),
    });
    api.commands.register({
      id: 'git.stashes',
      label: api.i18n.t('git.command.stashes'),
      run: () => void openStashList(api, session),
    });
    api.commands.register({
      id: 'git.fileHistory',
      label: api.i18n.t('git.command.file_history'),
      run: () => void openFileHistory(api, session),
    });
    api.editor.registerContextMenuItems((target) => {
      const vault = session.currentOk();
      const active = api.documents.active();
      if (target.surface !== 'editor' || target.docPath === null || vault === null || active === null) {
        return [];
      }
      if (active.vaultId !== vault.vaultId) {
        return [];
      }
      const path = target.docPath;
      return [{ label: api.i18n.t('git.menu.history'), icon: 'history', group: 'document', run: () => void openFileHistory(api, session, { repo: vault, path }) }];
    });
    api.commands.register({
      id: 'git.push',
      label: api.i18n.t('git.command.push'),
      run: () => void commands.remote(api.i18n.t('git.busy.pushing'), 'push'),
    });
    api.commands.register({
      id: 'git.pull',
      label: api.i18n.t('git.command.pull'),
      run: () => void commands.remote(api.i18n.t('git.busy.pulling'), 'pull'),
    });
    api.commands.register({
      id: 'git.refresh',
      label: api.i18n.t('git.command.refresh'),
      run: () => void session.pull('relocate'),
    });

    api.ui.registerWidget(createSourceControlWidget(api, session, commands));
    api.ui.registerSettingsPage(createGitSettingsPage(api, session));

    void api.vault
      .activeWorkspace()
      .catch(() => null)
      .then((workspace) => {
        session.state.inWorkspace = workspace !== null;
        return session.pull('cached');
      });
  },

  deactivate() {
    cleanup?.();
    cleanup = null;
  },
};

export default plugin;
