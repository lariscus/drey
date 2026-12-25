// i18n: catalog
import * as path from 'node:path';
import { i18n } from '../../shared/i18n';
import type { ChangedSettings } from './changed-settings';
import type { KeptPackages } from './kept-packages';
import { partsBetween, type Setup, type VersionChange } from './setup';
import { backText, changedText, notStartedText, type WayBack } from './version-words';
import type { VersionsHome } from './versions-home';

/** What the helper outside Drey (`build/own-versions-helper.ps1`) is told. It decides nothing by itself and says only what stands here. */
export interface HelperOrder {
  readonly format: 1;
  /** Null: there is nothing to go back to, and the helper only starts Drey. */
  readonly change: VersionChange | null;
  /** Drey's program. */
  readonly program: string;
  readonly installer: { readonly path: string; readonly sha256: string } | null;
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
  return orderOf(change, places, boxWords(change.to, way));
}

/** The order that lies ready for the way back; `change` null when there is none. */
export function wayBackOrder(change: VersionChange | null, places: OrderPlaces): HelperOrder {
  if (change === null) {
    return orderOf(null, places, {});
  }
  const { message, detail } = backText({ running: change.from, worked: change.to, changed: CHANGED, putAside: places.home.putAside });
  return orderOf(change, places, { ...boxWords(change.to, null), question: message, questionText: detail });
}

/** Stands in the prepared question for what the helper reads from the list of names when it asks. */
const CHANGED = '%CHANGED%';

/** The list of names as it is written for the helper, with the sentences for it. */
export function changedFile(changed: ChangedSettings): string {
  return `${JSON.stringify({ format: 1, ...changed, text: changedText(changed) }, null, 2)}\n`;
}

function orderOf(change: VersionChange | null, { home, packages, program, log }: OrderPlaces, words: Readonly<Record<string, string>>): HelperOrder {
  const needed = change !== null && partsBetween(change.from, change.to).installer ? change.to.installer : null;
  return {
    format: 1,
    change,
    program,
    installer: needed === null ? null : { path: packages.installerPath(needed), sha256: needed.sha256 },
    report: change === null ? path.join(home.folder, 'up.json') : home.reportOf(change.id),
    log,
    words: { ...commonWords(), ...words },
  };
}

function boxWords(to: Setup, way: WayBack | null): Readonly<Record<string, string>> {
  const { message, detail } = way === null ? { message: i18n.t('own_versions.box.not_started', { version: to.label }), detail: i18n.t('own_versions.box.no_report') } : notStartedText(to, way);
  const back: Readonly<Record<string, string>> = way?.possible === true ? { backTo: i18n.t('own_versions.box.back_to', { version: way.worked.label.replace(/^Drey /, '') }) } : {};
  return { notStarted: message, notStartedText: detail, ...back, changedFile: i18n.t('own_versions.problem.changed_file', { version: to.label }) };
}

const commonWords = (): Readonly<Record<string, string>> => ({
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
});
