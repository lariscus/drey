import type { DreyPluginApi, PluginRendererModule } from '../../../shared/plugin-api/renderer';
import { FindPanel } from './find-panel';
import { SearchReplace } from './search-replace';
import { createSearchSession } from './search-session';

/**
 * Search's window half: the panel `find` and the command `search.open` (Mod+Shift+F; with `{ tag }` it searches for that
 * tag, which is what a click on a tag pill sends).
 * `holdExit` keeps Drey from closing until a change across notes is written.
 */
export const createSearchModule = (holdExit: (work: Promise<void>) => void): PluginRendererModule => ({
  activate(api: DreyPluginApi) {
    const session = createSearchSession(api);
    const panel = new FindPanel(api, session, new SearchReplace(api, session, holdExit));

    api.commands.register({
      id: 'search.open',
      label: api.i18n.t('search.command.search'),
      keybinding: 'Mod+Shift+F',
      run: (payload) => {
        const tag = (payload as { tag?: unknown } | undefined)?.tag;
        if (typeof tag === 'string' && tag !== '') {
          session.clear();
          session.state.queryTags = [tag.toLowerCase().replace(/^#/, '')];
        }
        api.ui.revealWidget('find');
        session.notify();
        if (typeof tag === 'string' && tag !== '') {
          void session.run();
        }
        panel.focus();
      },
    });

    // A shortcut or a caller of before asks for a panel by the name of its mode: `tasks` is the panel of that id.
    api.commands.register({
      id: 'find.mode',
      label: api.i18n.t('search.command.mode'),
      hidden: true,
      run: (payload) => {
        const mode = (payload as { mode?: unknown } | undefined)?.mode;
        api.ui.revealWidget(typeof mode === 'string' && mode !== '' && mode !== 'search' ? mode : 'find');
      },
    });

    api.ui.registerWidget(panel.widget);
  },
});
