import type { DreyPluginApi, PluginSettingsPageContrib } from '../../../shared/plugin-api/renderer';

/** The reminder switch's config key (absent = on, the drawio fallback pattern). */
export const REMINDERS_ENABLED_KEY = 'remindersEnabled';

/** Settings → Panels and plugins → Tasks: the due-date reminder switch (req-65). Saves as it is made (rule 3). */
export function createTasksSettingsPage(api: DreyPluginApi): PluginSettingsPageContrib {
  const label = api.i18n.t('tasks.settings.reminders');
  const description = api.i18n.t('tasks.settings.reminders_desc');
  return {
    id: 'tasks',
    label: api.i18n.t('tasks.settings.label'),
    hint: api.i18n.t('tasks.settings.hint'),
    placement: 'plugins',
    entries: [{ key: 'tasks.reminders', label, description }],
    mount: (body) => {
      const card = api.ui.settings.card();
      const box = card.row({ label, description, key: 'tasks.reminders' }).toggle({
        value: true,
        onChange: (value) => {
          void api.settings.set(REMINDERS_ENABLED_KEY, value);
        },
      });
      body.appendChild(card.element);
      void api.settings.get<boolean>(REMINDERS_ENABLED_KEY).then((value) => {
        box.checked = value !== false;
      });
      return () => card.element.remove();
    },
  };
}
