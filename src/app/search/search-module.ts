import type { DreyPluginApi, PluginRendererModule } from '../../../shared/plugin-api/renderer';
import { createFindPanel, SEARCH_MODE } from './find-panel';
import { createSearchReplace } from './search-replace';
import { createSearchSession } from './search-session';

/**
 * Search's window half: the panel `find` and the command `search.open` (Mod+Shift+F; with `{ tag }` it searches for that
 * tag, which is what a click on a tag pill sends).
 */
export const searchModule: PluginRendererModule = {
  activate(api: DreyPluginApi) {
    const session = createSearchSession(api);
    const clear = (): void => session.clear();
    const panel = createFindPanel(api, session, createSearchReplace(api, session), clear);

    api.commands.register({
      id: 'search.open',
      label: api.i18n.t('search.command.search'),
      keybinding: 'Mod+Shift+F',
      run: (payload) => {
        const tag = (payload as { tag?: unknown } | undefined)?.tag;
        panel.showMode(SEARCH_MODE);
        if (typeof tag === 'string' && tag !== '') {
          clear();
          session.state.queryTags = [tag.toLowerCase().replace(/^#/, '')];
          panel.resetText();
        }
        api.ui.revealWidget('find');
        session.notify();
        if (typeof tag === 'string' && tag !== '') {
          void session.run();
        }
        panel.focus();
      },
    });

    api.commands.register({
      id: 'find.mode',
      label: api.i18n.t('search.command.mode'),
      run: (payload) => {
        const mode = (payload as { mode?: unknown } | undefined)?.mode;
        if (typeof mode === 'string' && mode !== '') {
          panel.showMode(mode);
        }
        api.ui.revealWidget('find');
        session.notify();
      },
    });

    api.ui.registerWidget(panel.widget);
  },
};
