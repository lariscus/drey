import type { DreyPluginApi, PluginSettingsPageContrib } from '../../../shared/plugin-api/renderer';
import type { VaultGitState } from '../shared/status.js';
import type { RepoSession } from './repo-session.js';

/** Settings → Panels and plugins → Git: the path of the git executable. */
export function createGitSettingsPage(api: DreyPluginApi, session: RepoSession): PluginSettingsPageContrib {
  return {
    id: 'git',
    label: api.i18n.t('git.settings.label'),
    hint: api.i18n.t('git.settings.hint'),
    placement: 'plugins',
    entries: [
      {
        key: 'git.executable',
        label: api.i18n.t('git.settings.executable'),
        description: api.i18n.t('git.settings.executable_hint'),
      },
    ],
    mount: (body) => {
      const card = api.ui.settings.card();
      const row = card.row({
        label: api.i18n.t('git.settings.executable'),
        description: api.i18n.t('git.settings.executable_hint'),
        key: 'git.executable',
      });
      const save = async (value: string): Promise<void> => {
        await api.settings.set('gitPath', value.trim());
        session.applyStates((await api.backend.invoke('configChanged')) as VaultGitState[]);
      };
      const input = row.text({
        value: '',
        mono: true,
        wide: true,
        onChange: (value) => void save(value).catch(() => undefined),
      });
      input.spellcheck = false;
      body.appendChild(card.element);

      void api.settings.get<string>('gitPath').then((value) => {
        input.value = value ?? '';
      });
      return () => card.element.remove();
    },
  };
}
