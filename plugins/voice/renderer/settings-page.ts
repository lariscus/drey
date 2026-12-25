// i18n: catalog
/** Settings → Voice: where the program and the model lie, which voice speaks, and how it sounds. */
import type { DreyPluginApi, SettingsCardHandle } from '../../../shared/plugin-api/renderer';
import { NORMAL_SPEED, SPEEDS, type VoiceSetup } from '../shared/voice.js';
import type { Voice } from './voice.js';
import { SETTINGS_PAGE } from './voice-button.js';

/** The two things on the disk the user points at; the main side opens the dialog and remembers the place. */
const PLACES = ['program', 'model'] as const;

export function registerVoiceSettings(api: DreyPluginApi, voice: Voice): void {
  const t = api.i18n.t.bind(api.i18n);
  const ask = (method: string, payload?: unknown) => voice.look(() => api.backend.invoke(method, payload) as Promise<VoiceSetup>).catch((error: unknown) => api.ui.toast({ text: error instanceof Error ? error.message : String(error), kind: 'error' }));

  const placeRow = (card: SettingsCardHandle, place: (typeof PLACES)[number], setup: VoiceSetup | null): void => {
    const row = card.row({ label: t(`voice.settings.${place}`), description: t(`voice.settings.${place}.description`), key: `voice.${place}` });
    // Shown, not typed: the window must not be able to name a program that is started.
    row.text({ value: setup?.[place] ?? '', wide: true, mono: true, disabled: true, onChange: () => undefined }).title = setup?.[place] ?? '';
    row.button({ label: t('voice.settings.choose'), onClick: () => void ask(`choose-${place}`) });
  };

  const draw = (): HTMLElement => {
    const { setup } = voice;
    const card = api.ui.settings.card();
    PLACES.forEach((place) => placeRow(card, place, setup));
    card.row({ label: t('voice.settings.voice'), key: 'voice.voice' }).select({
      value: setup?.voice ?? '',
      options: (setup?.voices ?? []).map((name) => ({ value: name, label: name })),
      disabled: (setup?.voices.length ?? 0) === 0,
      onChange: (name) => void ask('choose-voice', name),
    });
    card.row({ label: t('voice.settings.speed'), key: 'voice.speed' }).select({
      value: String(setup?.speed ?? NORMAL_SPEED),
      options: SPEEDS.map((speed) => ({ value: String(speed), label: t(speed === NORMAL_SPEED ? 'voice.settings.speed.normal' : 'voice.settings.speed.times', { speed }) })),
      onChange: (speed) => void ask('choose-speed', Number(speed)),
    });
    const fault = setup?.fault ?? null;
    const row = card.row({ label: t('voice.settings.try'), key: 'voice.try' });
    row.button({ label: t(voice.speaking ? 'voice.settings.try.stop' : 'voice.settings.try.start'), disabled: setup === null || fault !== null, onClick: () => (voice.speaking ? voice.stop() : voice.tryIt()) });
    if (fault !== null) {
      const reason = document.createElement('p');
      reason.className = 'status-error voice-fault';
      reason.textContent = t(`voice.fault.${fault}`);
      card.block(reason);
    }
    return card.element;
  };

  api.ui.registerSettingsPage({
    id: SETTINGS_PAGE,
    label: t('voice.settings.label'),
    hint: t('voice.settings.hint'),
    description: t('voice.settings.description'),
    entries: [...PLACES, 'voice', 'speed', 'try'].map((key) => ({ key: `voice.${key}`, label: api.i18n.lookup(`voice.settings.${key}`) })),
    mount: (body) => {
      const holder = document.createElement('div');
      const show = (): void => holder.replaceChildren(draw());
      show();
      body.append(holder);
      const off = voice.subscribe(show);
      void voice.look().catch(() => undefined); // what was missing may be there now
      return () => {
        off();
        holder.remove();
      };
    },
  });
}
