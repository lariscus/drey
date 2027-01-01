/** `drey_version`: the newest of the owner's own versions (ADR-0165), offered on a card that leads to Drey's own question. */
import { i18n } from '../../shared/i18n';
import type { AbilityTool } from '../../shared/plugin-api';
import type { UpdateService } from '../updater/update-service';
import { START_GUIDE } from './start-guide';

export type VersionPorts = Pick<UpdateService, 'ownReady' | 'checkManually'>;

const NONE = 'no newer version of his own lies ready, or Drey does not look for his own versions: Settings, About, Versions.';

export function versionTool(updates: VersionPorts): AbilityTool {
  return {
    name: 'drey_version',
    title: i18n.t('drey_ability.version.title'),
    description: 'Installs the newest version of Drey or of a plugin that the owner built himself. Drey asks him again before it closes.',
    parameters: { type: 'object', properties: {} },
    does: 'changes',
    card: async () => {
      const ready = await updates.ownReady();
      return ready === null ? NONE : { title: i18n.t('drey_ability.version.card', { version: ready.label }), ...(ready.title === '' ? {} : { text: ready.title }), button: i18n.t('drey_ability.version.button') };
    },
    run: async () => {
      const { phase, error } = await updates.checkManually();
      if (phase === 'error') {
        throw new Error(error ?? NONE);
      }
      return { text: 'Drey asks him now whether to install it.', files: [], brief: i18n.t('drey_ability.version.done') };
    },
  };
}

/** One line while a version waits that he did not skip; null on every other Drey, so it costs nothing there. */
export async function versionLine(updates: VersionPorts): Promise<string | null> {
  const ready = await updates.ownReady();
  return ready === null || ready.skipped ? null : `${ready.label}, which he built himself, is ready to install (guide \`${START_GUIDE}\`).`;
}
