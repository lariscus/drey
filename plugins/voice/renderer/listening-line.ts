// i18n: catalog
/** What the row of the speech recognition says and offers. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { LANGUAGES, type InstallFault, type VoiceSetup } from '../shared/voice-setup.js';
import { actsOf, faultText, mega, percentOf, type InstallLine } from './language-line.js';

type I18n = DreyPluginApi['i18n'];

export function listeningLine(i18n: I18n, setup: VoiceSetup): InstallLine {
  const { listening } = setup;
  const works = listening.state === 'loading' || listening.state === 'unpacking';
  const bar = listening.state !== 'installed' && listening.have > 0 ? { percent: percentOf(listening), stands: !works } : null;
  const error = listening.fault !== null;
  return { text: listening.fault === null ? stateText(i18n, setup) : whyNot(i18n, listening.fault, setup), error, bar, acts: actsOf({ ...listening, state: works ? 'loading' : listening.state }), blocked: blockedBy(i18n, setup) };
}

function blockedBy(i18n: I18n, setup: VoiceSetup): string | null {
  if (!setup.installable) {
    return i18n.t('voice.languages.unavailable');
  }
  const other = LANGUAGES.find((one) => setup.languages[one].state === 'loading');
  return other === undefined ? null : i18n.t('voice.languages.wait', { language: i18n.t(`voice.language.${other}`) });
}

function stateText(i18n: I18n, { listening }: VoiceSetup): string {
  const amount = { have: mega(listening.have), total: mega(listening.total) };
  switch (listening.state) {
    case 'loading':
      return i18n.t('voice.languages.loading', { ...amount, percent: percentOf(listening) });
    case 'unpacking':
      return i18n.t('voice.listening.unpacking', { percent: percentOf(listening) });
    case 'stopped':
      return i18n.t('voice.languages.stopped', amount);
    case 'installed':
      return i18n.t('voice.listening.installed', { size: mega(listening.takes) });
    case 'none':
      return i18n.t('voice.listening.first', { total: amount.total });
  }
}

/** The words of the languages where they are true here too. */
function whyNot(i18n: I18n, fault: InstallFault, { listening }: VoiceSetup): string {
  switch (fault.kind) {
    case 'refused':
      return i18n.t('voice.listening.refused', { host: fault.host });
    case 'exchanged':
    case 'missing':
      return i18n.t('voice.listening.exchanged', { total: mega(listening.total) });
    default:
      return faultText(i18n, fault, { ...listening, program: 0 });
  }
}
