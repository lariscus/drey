// i18n: catalog
/** What the row of a language says and offers, from the state the main side told. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { SpokenLanguage } from '../shared/spoken-words.js';
import { LANGUAGES, readsOwn, type InstallFault, type InstallState, type LanguageState, type VoiceSetup } from '../shared/voice-setup.js';

export type LanguageAct = 'install' | 'continue' | 'again' | 'cancel' | 'discard' | 'remove';

/** What a row says of something Drey installs. */
export interface InstallLine {
  readonly text: string;
  readonly error: boolean;
  /** How far the bar is; `stands`: nothing is loaded now. null = no bar. */
  readonly bar: { readonly percent: number; readonly stands: boolean } | null;
  /** The buttons from the left; the last one is always there. */
  readonly acts: readonly LanguageAct[];
  /** Why nothing can be loaded now. */
  readonly blocked: string | null;
}

type I18n = Pick<DreyPluginApi, 'i18n'>['i18n'];

const MEGA = 1_000_000;
export const mega = (bytes: number): number => Math.round(bytes / MEGA);
export const percentOf = ({ have, total }: Pick<LanguageState, 'have' | 'total'>): number => (total === 0 ? 0 : Math.floor((100 * have) / total));

/** The acts that load something. */
export const loads = (act: LanguageAct): boolean => act === 'install' || act === 'continue' || act === 'again';

export function languageLine(i18n: I18n, setup: VoiceSetup, language: SpokenLanguage): InstallLine {
  const state = setup.languages[language];
  const bar = state.state !== 'installed' && state.have > 0 ? { percent: percentOf(state), stands: state.state !== 'loading' } : null;
  return { text: textOf(i18n, setup, language), error: state.fault !== null, bar, acts: actsOf(state), blocked: blockedBy(i18n, setup, language) };
}

export const works = ({ state }: Pick<InstallState, 'state'>): boolean => state === 'loading' || state === 'unpacking' || state === 'testing';

/** Why nothing can be loaded now: one installation at a time. */
export function blockedBy(i18n: I18n, setup: VoiceSetup, mine: SpokenLanguage | 'listening' | 'both'): string | null {
  if (!setup.installable) {
    return i18n.t('voice.languages.unavailable');
  }
  const other = LANGUAGES.find((one) => one !== mine && setup.languages[one].state === 'loading');
  if (other !== undefined) {
    return i18n.t('voice.languages.wait', { language: i18n.t(`voice.language.${other}`) });
  }
  if (mine !== 'listening' && works(setup.listening)) {
    return i18n.t('voice.listening.wait');
  }
  return mine !== 'both' && setup.both !== null && works(setup.both) ? i18n.t('voice.both.wait') : null;
}

export function actsOf({ state, fault, have }: Pick<InstallState, 'state' | 'fault' | 'have'>): readonly LanguageAct[] {
  if (state === 'installed') {
    return fault === null ? ['remove'] : ['remove', 'again'];
  }
  if (state !== 'stopped') {
    return [state === 'none' ? 'install' : 'cancel'];
  }
  const on = fault === null ? 'continue' : 'again';
  return have > 0 ? ['discard', on] : [on];
}

function textOf(i18n: I18n, { languages, own, takes }: VoiceSetup, language: SpokenLanguage): string {
  const state = languages[language];
  const { have, total, program, voices } = state;
  const amount = { have: mega(have), total: mega(total) };
  if (state.fault !== null) {
    return faultText(i18n, state.fault, state);
  }
  switch (state.state) {
    case 'loading':
      return i18n.t('voice.languages.loading', { ...amount, percent: percentOf(state) });
    case 'stopped':
      return i18n.t('voice.languages.stopped', amount);
    case 'installed':
      return i18n.t('voice.languages.installed', { size: mega(takes[language]), program: mega(takes.program) });
    case 'none':
      if (readsOwn(own, language)) {
        return i18n.t('voice.languages.own', { own, total: amount.total, program });
      }
      return program > 0
        ? i18n.t('voice.languages.first', { total: amount.total, program: mega(program), voices, rest: mega(total - program) })
        : i18n.t('voice.languages.more', { total: amount.total, voices });
  }
}

export function faultText(i18n: I18n, fault: InstallFault, { have, total, program }: Pick<LanguageState, 'have' | 'total' | 'program'>): string {
  switch (fault.kind) {
    case 'unreachable':
      return have > 0 ? i18n.t('voice.languages.unreachable_kept', { host: fault.host, have: mega(have), total: mega(total) }) : i18n.t('voice.languages.unreachable', { host: fault.host });
    case 'refused':
      return i18n.t('voice.languages.refused', { host: fault.host });
    case 'wrong':
      return i18n.t('voice.languages.wrong', { file: fault.file });
    case 'space':
      return i18n.t('voice.languages.space', { drive: fault.drive, free: Math.floor(fault.free / MEGA), needed: Math.ceil(fault.needed / MEGA) });
    case 'blocked':
      return i18n.t('voice.languages.blocked');
    case 'exchanged':
    case 'missing':
      return i18n.t(`voice.languages.${fault.kind}`, { program: mega(program) });
  }
}
