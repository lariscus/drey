// i18n: catalog
/** What the row of the voice for both languages says and offers. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { BothFault, BothSetup, VoiceSetup } from '../shared/voice-setup.js';
import type { InstallLine } from './language-line.js';

type I18n = Pick<DreyPluginApi['i18n'], 't'>;

/** One digit behind the point, and none that is a zero. */
const tenths = (value: number): number => Math.round(value * 10) / 10;
export const giga = (bytes: number): number => tenths(bytes / 1_000_000_000);
/** The memory of a card is counted in powers of two. */
const memory = (bytes: number): number => tenths(bytes / 2 ** 30);

export function bothLine(i18n: I18n, setup: VoiceSetup, both: BothSetup): InstallLine {
  if (both.state === 'installed') {
    const { fault, takes, card } = both;
    const text = fault !== null ? faultText(i18n, fault) : i18n.t(card === null ? 'voice.both.installed' : 'voice.both.installed_on', { size: giga(takes), card: card ?? '' });
    return { text, error: fault !== null, bar: null, acts: fault === null ? ['remove'] : ['remove', 'again'], blocked: null };
  }
  const unfit = unfitText(i18n, both);
  return { text: unfit ?? i18n.t('voice.both.first', { total: giga(both.takes) }), error: false, bar: null, acts: ['install'], blocked: setup.installable ? unfit : i18n.t('voice.languages.unavailable') };
}

/** Why this computer cannot do it; null: it can, or that is seen after the download. */
function unfitText(i18n: I18n, { check }: BothSetup): string | null {
  switch (check.kind) {
    case 'none':
      return i18n.t('voice.both.no_card');
    case 'small':
      return i18n.t('voice.both.small', { card: check.card, memory: memory(check.memory) });
    default:
      return null;
  }
}

function faultText(i18n: I18n, fault: BothFault): string {
  switch (fault.kind) {
    case 'slow':
      return i18n.t('voice.both.slow', { card: fault.card, seconds: Math.ceil(fault.factor * 10) / 10 });
    case 'no_card':
      return i18n.t('voice.both.no_card');
    case 'blocked':
      return i18n.t('voice.languages.blocked');
    case 'exchanged':
      return i18n.t('voice.fault.program_changed');
  }
}
