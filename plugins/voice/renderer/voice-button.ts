// i18n: catalog
/** The one button of the voice, in the composer's tool row: a loudspeaker crossed out or on, stop, or what is missing. */
import type { ConversationStrip, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { LANGUAGES, type VoiceSetup } from '../shared/voice-setup.js';
import type { Awaited } from './awaited.js';
import { percentOf } from './language-line.js';
import type { Voice } from './voice.js';

const ICONS = { missing: 'volume-x', off: 'volume-x', on: 'volume-2', reading: 'volume-stop' } as const;
const TITLES = { off: 'voice.button.read', on: 'voice.button.off', reading: 'voice.button.stop' } as const;

export const SETTINGS_PAGE = 'voice';

export function openVoiceSettings(api: Pick<DreyPluginApi, 'commands'>): void {
  api.commands.run('settings.open', { category: SETTINGS_PAGE });
}

/** What is missing, or how far it is loaded. */
function missing({ i18n }: Pick<DreyPluginApi, 'i18n'>, setup: VoiceSetup): string {
  const loading = [...LANGUAGES.map((language) => setup.languages[language]), ...(setup.both === null ? [] : [setup.both])].find(({ state }) => state === 'loading');
  return loading === undefined ? i18n.t('voice.button.missing', { reason: i18n.t(`voice.fault.${setup.fault!}`) }) : i18n.t('voice.button.loading', { percent: percentOf(loading) });
}

export function voiceButton(api: Pick<DreyPluginApi, 'i18n' | 'ui' | 'commands'>, voice: Voice, awaited: Pick<Awaited, 'hear'>): ConversationStrip {
  return (host, screen) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn voice-button';
    let drawn = '';
    const draw = (): void => {
      const fault = voice.setup?.fault ?? null;
      const look = fault !== null ? 'missing' : voice.reading ? 'reading' : voice.on ? 'on' : 'off';
      const title = look === 'missing' ? missing(api, voice.setup!) : api.i18n.t(TITLES[look]);
      if (`${look}|${title}` === drawn) {
        return;
      }
      drawn = `${look}|${title}`;
      button.dataset['voice'] = look;
      button.title = title;
      // Pressed says on and off, so its name stays; a stop is another act.
      button.setAttribute('aria-label', look === 'on' ? api.i18n.t('voice.button.read') : title);
      button.setAttribute('aria-pressed', String(fault === null && voice.on));
      button.replaceChildren(api.ui.icon(ICONS[look]));
    };
    button.addEventListener('click', () => (voice.setup?.fault != null ? openVoiceSettings(api) : voice.press()));
    host.append(button);
    const hear = (): void => {
      awaited.hear(screen);
      voice.hear(screen, screen.answer());
    };
    const offs = [voice.subscribe(draw), screen.onChange(hear)];
    hear();
    draw();
    return () => {
      offs.forEach((off) => off());
      voice.leave(screen);
      button.remove();
    };
  };
}
