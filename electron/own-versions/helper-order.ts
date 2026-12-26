// i18n: catalog
import * as path from 'node:path';
import { i18n } from '../../shared/i18n';
import type { ChangedSettings } from './changed-settings';
import type { KeptPackage, KeptPackages } from './kept-packages';
import { partsBetween, type Setup, type VersionChange } from './setup';
import { backText, changedText, notStartedText, type WayBack } from './version-words';
import type { VersionsHome } from './versions-home';

/** What the helper outside Drey (`build/own-versions-helper.ps1`) is told. It decides nothing by itself and says only what stands here. */
export interface HelperOrder {
  readonly format: 1;
  /** Null: there is nothing to go back to, and the helper starts Drey. */
  readonly change: VersionChange | null;
  /** Drey's program. */
  readonly program: string;
  /** What the change installs; without a change, the kept installer of the version that runs. */
  readonly installer: { readonly path: string; readonly sha256: string } | null;
  /** On the way back: the packages Drey will put in place, which the helper checks before it closes anything. */
  readonly packages: readonly KeptPackage[];
  /** The file Drey writes once it is up. */
  readonly report: string;
  /** The log that *Show the log* opens. */
  readonly log: string;
  readonly words: Readonly<Record<string, string>>;
}

export interface OrderPlaces {
  readonly home: VersionsHome;
  readonly packages: KeptPackages;
  readonly program: string;
  /** Drey's log. */
  readonly log: string;
}

/** The order for a change that starts now. `way`: where the box leads when the version does not start; null on the way back itself. */
export function changeOrder(change: VersionChange, way: WayBack | null, places: OrderPlaces): HelperOrder {
  return orderOf(change, neededOf(change), places, boxWords(change.to, way));
}

/** The order that lies ready while the version that runs is the one to return to: it can be started, or installed again. */
export function sameOrder(running: Setup, places: OrderPlaces): HelperOrder {
  return orderOf(null, running.installer, places, boxWords(running, null));
}

/** The order that lies ready for the way back. `kept`: the packages it needs. */
export function wayBackOrder(change: VersionChange, kept: readonly KeptPackage[], places: OrderPlaces): HelperOrder {
  const { message, detail } = backText({ running: change.from, worked: change.to, changed: CHANGED, putAside: places.home.putAside });
  return { ...orderOf(change, neededOf(change), places, { ...boxWords(change.to, null), question: message, questionText: detail }), packages: kept };
}

/** Stands in the prepared question for what the helper reads from the list of names when it asks. */
const CHANGED = '%CHANGED%';

/** The list of names as it is written for the helper, with the sentences for it. */
export function changedFile(changed: ChangedSettings): string {
  return `${JSON.stringify({ format: 1, ...changed, text: changedText(changed) }, null, 2)}\n`;
}

const neededOf = ({ from, to }: VersionChange): Setup['installer'] => (partsBetween(from, to).installer ? to.installer : null);

function orderOf(change: VersionChange | null, needed: Setup['installer'], { home, packages, program, log }: OrderPlaces, words: Readonly<Record<string, string>>): HelperOrder {
  return {
    format: 1,
    change,
    program,
    installer: needed === null ? null : { path: packages.installerPath(needed), sha256: needed.sha256 },
    packages: [],
    report: change === null ? path.join(home.folder, 'up.json') : home.reportOf(change.id),
    log,
    words: { ...commonWords(home), ...words },
  };
}

function boxWords(to: Setup, way: WayBack | null): Readonly<Record<string, string>> {
  const { message, detail } = way === null ? { message: i18n.t('own_versions.box.not_started', { version: to.label }), detail: i18n.t('own_versions.box.no_report') } : notStartedText(to, way);
  const back: Readonly<Record<string, string>> = way?.possible === true ? { backTo: i18n.t('own_versions.box.back_to', { version: way.worked.label.replace(/^Drey /, '') }) } : {};
  return { notStarted: message, notStartedText: detail, ...back, changedFile: i18n.t('own_versions.problem.changed_file', { version: to.label }) };
}

const commonWords = (home: VersionsHome): Readonly<Record<string, string>> => ({
  title: 'Drey',
  wait: i18n.t('own_versions.box.wait'),
  showLog: i18n.t('own_versions.box.show_log'),
  close: i18n.t('own_versions.box.close'),
  goBack: i18n.t('own_versions.back.button'),
  cancel: i18n.t('own_versions.back.cancel'),
  unknown: i18n.t('own_versions.back.unknown'),
  cutOff: i18n.t('own_versions.box.cut_off'),
  stillOpen: i18n.t('own_versions.box.still_open'),
  underway: i18n.t('own_versions.box.underway'),
  mayNotRun: i18n.t('own_versions.box.may_not_run', { folder: home.packages }),
  gone: i18n.t('own_versions.box.gone'),
  goneText: i18n.t('own_versions.box.gone_text'),
  goneNoInstaller: i18n.t('own_versions.box.gone_no_installer'),
  installAgain: i18n.t('own_versions.box.install_again'),
  failed: i18n.t('own_versions.stuck.message'),
  changedPackage: i18n.t('own_versions.problem.changed_file', { version: '%NAME%' }),
});
