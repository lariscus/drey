// i18n: catalog
/** What the buttons of the speech recognition do. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { InstallEnd } from '../shared/voice-setup.js';
import { mega, type LanguageAct } from './language-line.js';
import type { Voice } from './voice.js';

export async function installRecognition(api: DreyPluginApi, voice: Voice, what: LanguageAct): Promise<void> {
  const { t } = api.i18n;
  if (what === 'remove') {
    const message = t('voice.listening.remove.ask', { size: mega(voice.setup?.listening.takes ?? 0) });
    if (!(await api.ui.confirm({ message, confirmLabel: t('voice.languages.remove'), danger: true }))) {
      return;
    }
  }
  const act = what === 'continue' || what === 'again' ? 'install' : what;
  const end = (await api.backend.invoke(`listening-${act}`)) as InstallEnd | undefined;
  if (end === 'busy') {
    api.ui.toast({ text: t('voice.listening.busy') });
  } else if (end === 'installed') {
    api.ui.toast({ text: t('voice.listening.done') });
  }
}
