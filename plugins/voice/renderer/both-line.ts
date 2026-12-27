// i18n: catalog
/** What the row of the voice for both languages says and offers. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { BothFault, BothSetup, InstallFault, VoiceSetup } from '../shared/voice-setup.js';
import { actsOf, blockedBy, faultText as installFault, percentOf, works, type InstallLine } from './language-line.js';

type I18n = DreyPluginApi['i18n'];

/** One digit behind the point, and none that is a zero. */
const tenths = (value: number, round = Math.round): number => round(value * 10) / 10;
export const giga = (bytes: number): number => tenths(bytes / 1_000_000_000);
/** The memory of a card is counted in powers of two. */
const memory = (bytes: number): number => tenths(bytes / 2 ** 30);

/** With its unit, as it is counted in both. */
const size = (i18n: I18n, bytes: number, round = Math.round): string =>
  bytes < 1_000_000_000 ? i18n.t('voice.both.mega', { size: round(bytes / 1_000_000) }) : i18n.t('voice.both.giga', { size: tenths(bytes / 1_000_000_000, round) });

export function bothLine(i18n: I18n, setup: VoiceSetup, both: BothSetup): InstallLine {
  const { state, fault, unfit, have } = both;
  const wrong = fault ?? unfit;
  return {
    text: fault !== null ? notInstalled(i18n, fault, both) : unfit !== null ? faultText(i18n, unfit) : stateText(i18n, both),
    error: wrong !== null,
    bar: state !== 'installed' && state !== 'testing' && have > 0 ? { percent: percentOf(both), stands: !works(both) } : null,
    acts: state === 'installed' ? (wrong === null ? ['remove'] : ['remove', 'again']) : actsOf(both),
    blocked: blockedBy(i18n, setup, 'both') ?? (state === 'installed' ? null : unfitText(i18n, both)),
  };
}

function stateText(i18n: I18n, both: BothSetup): string {
  const { state, have, total, takes, card } = both;
  const amount = { have: size(i18n, have), total: size(i18n, total) };
  switch (state) {
    case 'loading':
      return i18n.t('voice.both.loading', { ...amount, percent: percentOf(both) });
    case 'unpacking':
      return i18n.t('voice.listening.unpacking', { percent: percentOf(both) });
    case 'testing':
      return i18n.t('voice.both.testing');
    case 'stopped':
      return i18n.t('voice.both.stopped', amount);
    case 'installed':
      return i18n.t('voice.both.installed', { size: giga(takes), card: card ?? '' });
    case 'none':
      return unfitText(i18n, both) ?? i18n.t('voice.both.first', { total: giga(total) });
  }
}

/** The words of the languages where they are true here too. */
function notInstalled(i18n: I18n, fault: InstallFault, both: BothSetup): string {
  if (fault.kind === 'refused') {
    return i18n.t('voice.listening.refused', { host: fault.host });
  }
  if (fault.kind === 'unreachable' && both.have > 0) {
    return i18n.t('voice.both.unreachable_kept', { host: fault.host, have: size(i18n, both.have), total: size(i18n, both.total) });
  }
  if (fault.kind === 'space') {
    return i18n.t('voice.both.space', { drive: fault.drive, free: size(i18n, fault.free, Math.floor), needed: size(i18n, fault.needed, Math.ceil) });
  }
  return installFault(i18n, fault, both);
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
  }
}
