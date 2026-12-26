// i18n: catalog
import { i18n } from '../../shared/i18n';
import { whenOf, type VersionReceipt } from '../../shared/own-versions';
import type { ChangedSettings } from './changed-settings';
import { labelOf, pluginLabels, type Setup } from './setup';

/** A box: its first line, and the paragraphs below. */
export interface BoxText {
  readonly message: string;
  readonly detail: string;
}

/** What ends or is interrupted when Drey closes. */
export interface RunningWork {
  readonly agents: number;
  /** Drey Service goes on during the installation, and the agents with it. */
  readonly agentsStay: boolean;
  readonly answers: number;
  /** What the plugins say of theirs, each a whole sentence. */
  readonly programs: readonly string[];
}

export interface WayBack {
  readonly worked: Setup;
  readonly possible: boolean;
}

const NAMES_SHOWN = 8;
const paragraphs = (parts: readonly (string | null)[]): string => parts.filter((part) => part !== null && part !== '').join('\n\n');

/** The one question before an installation. */
export function noticeText(receipt: VersionReceipt, work: RunningWork, { worked, possible }: WayBack): BoxText {
  return {
    message: i18n.t('own_versions.notice.message', { version: labelOf(receipt) }),
    detail: paragraphs([
      madeFrom(receipt),
      receipt.parts.flatMap(({ name, version, changes }, i) => (changes === '' ? [] : [`${i === 0 ? name : `${name} ${version}`}: ${changes}`])).join('\n'),
      work.agents === 0 ? null : i18n.t(work.agentsStay ? 'own_versions.notice.agents_stay' : 'own_versions.notice.agents', { count: work.agents }),
      [...(work.answers === 0 ? [] : [i18n.t('own_versions.notice.answers', { count: work.answers })]), ...work.programs].join('\n'),
      possible ? i18n.t('own_versions.notice.back', { version: worked.label }) : noWayBack(worked),
    ]),
  };
}

export const noWayBack = ({ label }: Setup): string => i18n.t('own_versions.no_way_back', { version: label });

function madeFrom({ madeAt, title, ticket }: VersionReceipt): string {
  const at = new Date(madeAt);
  const today = at.toDateString() === new Date().toDateString();
  const when = today ? i18n.t('own_versions.at_time', { time: i18n.formatTime(at) }) : i18n.t('own_versions.on_date', { date: i18n.formatDateTime(at) });
  return title === '' ? i18n.t('own_versions.notice.made', { when }) : i18n.t('own_versions.notice.made_from', { when, title: withTicket(`“${title}”`, ticket) });
}

const withTicket = (title: string, ticket: string | null): string => (ticket === null ? title : `${title} (${ticket})`);

const until = ({ until: at }: Setup): string | null => (at === null ? null : whenOf(i18n, at));
const list = (names: readonly string[]): string =>
  names.length <= NAMES_SHOWN ? names.join(', ') : i18n.t('own_versions.back.more', { names: names.slice(0, NAMES_SHOWN).join(', '), count: names.length - NAMES_SHOWN });

/** What changed since the copy, by name; null when it cannot be said. */
export function changedText(changed: ChangedSettings | null): string | null {
  if (changed === null) {
    return null;
  }
  const { settings, keys } = changed;
  return [
    settings.length === 0 ? i18n.t('own_versions.back.unchanged') : `${i18n.t('own_versions.back.changed', { count: settings.length })}\n${list(settings)}`,
    ...(keys.length === 0 ? [] : [i18n.t('own_versions.back.keys', { names: list(keys) })]),
  ].join('\n');
}

export interface BackQuestion {
  readonly running: Setup;
  readonly worked: Setup;
  /** The sentences of `changedText`. */
  readonly changed: string | null;
  /** Where the settings of now are put. */
  readonly putAside: string;
}

/** The question before going back. */
export function backText({ running, worked, changed, putAside }: BackQuestion): BoxText {
  const when = until(worked);
  const plugins = pluginLabels(worked).join(', ');
  return {
    message: i18n.t('own_versions.back.message', { version: worked.label }),
    detail: paragraphs([
      when === null ? null : plugins === '' ? i18n.t('own_versions.back.ran', { when }) : i18n.t('own_versions.back.ran_with', { when, plugins }),
      i18n.t('own_versions.back.stays'),
      `${i18n.t('own_versions.back.settings', { when: worked.until === null ? i18n.t('own_versions.back.then') : whenShort(worked.until) })} ${changed ?? i18n.t('own_versions.back.unknown')}`,
      i18n.t('own_versions.back.aside', { folder: putAside }),
      running.receipt === null ? null : [...(running.ticket === null ? [] : [i18n.t('own_versions.back.ticket', { ticket: running.ticket })]), i18n.t('own_versions.back.file', { version: running.label })].join(' '),
    ]),
  };
}

/** The helper's box when no report came. */
export function notStartedText(to: Setup, { worked, possible }: WayBack): BoxText {
  const when = until(worked);
  return {
    message: i18n.t('own_versions.box.not_started', { version: to.label }),
    detail: paragraphs([
      i18n.t('own_versions.box.no_report'),
      !possible
        ? noWayBack(worked)
        : when === null
        ? i18n.t('own_versions.box.stays', { version: worked.label })
        : i18n.t('own_versions.box.ran', { version: worked.label, when, back: whenShort(worked.until!) }),
    ]),
  };
}

const whenShort = (iso: string): string => (new Date(iso).toDateString() === new Date().toDateString() ? i18n.formatTime(new Date(iso)) : i18n.formatDateTime(new Date(iso)));
