import type { MessageKey } from '../../../../shared/i18n';
import type { OfferedPlugin, OfferedPluginsView } from '../../../../shared/ipc-api';

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

/** The button of an offered plugin. */
export interface OfferPress {
  readonly act: 'install' | 'cancel';
  readonly label: string;
  readonly title: string;
  readonly disabled: boolean;
}

/** What the row of an offered plugin says beside its name. */
export interface OfferLine {
  readonly text: string;
  readonly error: boolean;
  /** Percent; null while there is nothing to measure. */
  readonly bar: number | null;
  readonly version: string;
  readonly press: OfferPress | null;
}

const MB = 1_000_000;

/** Whole megabytes, and a tenth where the package has less than one. */
const megabytes = (bytes: number): number => (bytes < MB ? Math.max(0.1, Math.round((bytes / MB) * 10) / 10) : Math.round(bytes / MB));

export function offerLine(plugin: OfferedPlugin, { run, failed }: Omit<OfferedPluginsView, 'plugins'>, t: Translate): OfferLine {
  const mine = run?.id === plugin.id ? run : null;
  const error = mine === null && failed?.id === plugin.id;
  const offered = t('settings.offered.package', { version: plugin.version, size: megabytes(plugin.size) });
  return {
    text: mine !== null ? runText(plugin, mine, t) : error ? failed!.message : plugin.description,
    error,
    bar: mine?.loaded == null ? null : percentOf(mine.loaded, plugin.size),
    version: plugin.installed?.version ?? offered,
    press: mine === null ? offerPress(plugin, { busy: run !== null, error, offered }, t) : cancelPress(mine.phase === 'installing', t),
  };
}

const percentOf = (loaded: number, size: number): number => Math.floor((loaded / size) * 100);

function runText({ size }: OfferedPlugin, { phase, loaded }: NonNullable<OfferedPluginsView['run']>, t: Translate): string {
  if (phase === 'installing') {
    return t('settings.offered.installing');
  }
  if (loaded === null) {
    return t('settings.offered.downloading');
  }
  return t('settings.offered.downloading_of', { loaded: size < MB ? megabytes(loaded) : Math.round(loaded / MB), size: megabytes(size), percent: percentOf(loaded, size) });
}

function cancelPress(tooLate: boolean, t: Translate): OfferPress {
  return { act: 'cancel', label: t('settings.offered.cancel'), title: tooLate ? t('settings.offered.too_late') : '', disabled: tooLate };
}

function offerPress({ act, blocked }: OfferedPlugin, { busy, error, offered }: { busy: boolean; error: boolean; offered: string }, t: Translate): OfferPress | null {
  if (act === null) {
    return null;
  }
  if (blocked !== null) {
    return { act: 'install', label: t(blocked.newerDrey ? 'settings.offered.newer_drey' : 'settings.widgets.status.incompatible'), title: blocked.reason, disabled: true };
  }
  const label = t(error ? 'settings.offered.retry' : act === 'update' ? 'settings.offered.update' : 'settings.offered.install');
  return { act: 'install', label, title: busy ? t('settings.offered.other_running') : act === 'update' ? offered : '', disabled: busy };
}
