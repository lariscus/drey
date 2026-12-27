import * as fs from 'node:fs';
import * as path from 'node:path';
import type { InstalledPlugin, MainPluginContext, PluginInstallAnswer, PluginManifest } from '../../shared/plugin-api';
import { i18n } from '../../shared/i18n';
import type { PluginDialogs } from './plugin-dialogs';
import type { PluginInstaller } from './plugin-installer';

export interface AskedInstallsDeps {
  readonly userRoot: string;
  readonly installer: Pick<PluginInstaller, 'read' | 'put' | 'isWaiting'>;
  readonly dialogs: Pick<PluginDialogs, 'ask'>;
  /** The version of a plugin that runs now, null when none does. */
  readonly running: (id: string) => string | null;
  readonly restart: () => void;
}

const INSTALL = 0;
const CANCEL = 1;
const LONGEST_SHOWN = 80;

/**
 * `ctx.plugins`: a plugin hands Drey a package, and Drey asks the user. The question is a dialog of the system, which no
 * page and no window side of a plugin can press. The package may come from anywhere, so it is read once: what the
 * question names is what is installed, whatever happens to the file meanwhile.
 */
export class AskedInstalls {
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: AskedInstallsDeps) {}

  /** What the plugin called `askedBy` gets as its `ctx.plugins`. */
  contextFor(askedBy: string): MainPluginContext['plugins'] {
    return {
      install: (zip, options) => {
        // One question at a time.
        const next = this.last.then(() => this.install(askedBy, zip, options?.windowId));
        this.last = next.catch(() => undefined);
        return next;
      },
      installed: (id) => Promise.resolve(this.installed(id)),
      restart: () => this.deps.restart(),
    };
  }

  private async install(askedBy: string, zip: string, windowId: number | undefined): Promise<PluginInstallAnswer> {
    const { installer, dialogs } = this.deps;
    const read = await installer.read(zip);
    if ('problem' in read) {
      return { status: 'failed', ...read.problem };
    }
    const { manifest } = read;
    const before = this.onDisk(manifest.id);
    const pressed = await dialogs.ask({
      message: i18n.t('plugins.ask.message', { name: shown(manifest.name), version: shown(manifest.version) }),
      detail: [
        i18n.t('plugins.ask.id', { id: manifest.id }),
        i18n.t('plugins.ask.by', { name: shown(askedBy) }),
        ...(before === null ? [] : [i18n.t('plugins.ask.replaces', { name: shown(before.name), version: shown(before.version) })]),
        i18n.t('plugins.ask.rights'),
      ].join('\n'),
      buttons: [i18n.t('plugins.ask.install'), i18n.t('plugins.ask.cancel')],
      cancel: CANCEL,
      ...(windowId === undefined ? {} : { windowId }),
    });
    if (pressed !== INSTALL) {
      return { status: 'refused' };
    }
    const done = await installer.put(read);
    return done.status === 'error'
      ? { status: 'failed', reason: done.reason, message: done.message }
      : { status: 'installed', id: manifest.id, name: manifest.name, version: manifest.version, replaced: before?.version ?? null };
  }

  private installed(id: string): InstalledPlugin | null {
    const { installer, running } = this.deps;
    const found = this.onDisk(id);
    return found === null ? null : { name: found.name, version: found.version, running: running(id), restartWaiting: installer.isWaiting(id) };
  }

  private onDisk(id: string): Pick<PluginManifest, 'name' | 'version'> | null {
    if (path.basename(id) !== id) {
      return null;
    }
    try {
      const { name, version } = JSON.parse(fs.readFileSync(path.join(this.deps.userRoot, id, 'plugin.json'), 'utf8')) as Partial<PluginManifest>;
      return typeof name === 'string' && typeof version === 'string' ? { name, version } : null;
    } catch {
      return null;
    }
  }
}

/** A word from a package on one line of Drey's question: without line breaks and signs that hide or turn text around. */
function shown(word: string): string {
  const plain = word.replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim();
  return plain.length > LONGEST_SHOWN ? `${plain.slice(0, LONGEST_SHOWN)}…` : plain;
}
