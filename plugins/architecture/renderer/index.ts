import type { DreyPluginApi, PluginSettingsPageContrib, PluginRendererModule } from '../../../shared/plugin-api/renderer';
import { offerChangeFiles } from './change-files';
import { Requests } from './requests';
import { SHOW_KEY, Waking } from './waking';

/** Settings, Panels and plugins, Architecture: the switch that wakes the plugin. Off until the owner ticks it. */
function settingsPage(api: DreyPluginApi, waking: Waking): PluginSettingsPageContrib {
  const { t } = api.i18n;
  const row = { label: t('architecture.settings.show'), description: t('architecture.settings.show_desc'), key: 'architecture.show' };
  return {
    id: 'architecture',
    label: t('architecture.title'),
    hint: t('architecture.settings.hint'),
    placement: 'plugins',
    entries: [row],
    mount: (body) => {
      const card = api.ui.settings.card();
      const box = card.row(row).toggle({
        value: false,
        onChange: (value) => {
          void api.settings.set(SHOW_KEY, value);
          waking.switchTo(value);
        },
      });
      body.appendChild(card.element);
      void api.settings.get<boolean>(SHOW_KEY).then((value) => (box.checked = value === true));
      return () => card.element.remove();
    },
  };
}

const plugin: PluginRendererModule = {
  activate(api) {
    const waking = new Waking(api, new Requests(api));
    api.ui.registerSettingsPage(settingsPage(api, waking));
    // The payload is described in plugins/authoring/main.md and comes from other plugins: data, never trusted.
    api.commands.register({
      id: 'architecture.showChange',
      label: api.i18n.t('architecture.title'),
      hidden: true,
      run: (payload) => {
        const answer = (payload as { readonly answer?: unknown } | null | undefined)?.answer;
        const tell = (why: string | null): void => (typeof answer === 'function' ? void answer(why) : undefined);
        void waking.show(payload).then(tell, (error: unknown) => {
          console.error('[architecture]', error);
          tell(api.i18n.t('architecture.take.failed'));
        });
      },
    });
    offerChangeFiles(api, (payload) => waking.show(payload));
    void waking.start();
  },
};

export default plugin;
