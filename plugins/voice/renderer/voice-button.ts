// i18n: catalog
/** The one button of the voice, in the composer's tool row: read aloud, stop, or what is missing. */
import type { ConversationStrip, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { Voice } from './voice.js';

export const SETTINGS_PAGE = 'voice';

export function openVoiceSettings(api: Pick<DreyPluginApi, 'commands'>): void {
  api.commands.run('settings.open', { category: SETTINGS_PAGE });
}

export function voiceButton(api: Pick<DreyPluginApi, 'i18n' | 'ui' | 'commands'>, voice: Voice): ConversationStrip {
  return (host, screen) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn voice-button';
    let drawn = '';
    const draw = (): void => {
      const fault = voice.setup?.fault ?? null;
      const look = fault !== null ? 'missing' : voice.speaking ? 'speaking' : voice.on ? 'on' : 'off';
      const title = fault !== null ? api.i18n.t('voice.button.missing', { reason: api.i18n.t(`voice.fault.${fault}`) }) : api.i18n.t(look === 'speaking' ? 'voice.button.stop' : 'voice.button.read');
      if (`${look}|${title}` === drawn) {
        return;
      }
      drawn = `${look}|${title}`;
      button.dataset['voice'] = look;
      button.title = title;
      button.setAttribute('aria-label', title);
      button.setAttribute('aria-pressed', String(fault === null && voice.on));
      button.setAttribute('aria-disabled', String(fault !== null));
      button.replaceChildren(api.ui.icon(look === 'speaking' ? 'square' : 'volume-2'));
    };
    button.addEventListener('click', () => (voice.setup?.fault != null ? openVoiceSettings(api) : voice.press()));
    host.append(button);
    const hear = (): void => voice.hear(screen.answer());
    const offs = [voice.subscribe(draw), screen.onChange(hear)];
    hear();
    draw();
    return () => {
      offs.forEach((off) => off());
      voice.hear(null); // the conversation is closed
      button.remove();
    };
  };
}
