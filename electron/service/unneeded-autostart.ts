import type { AutostartOwner } from '../../packages/drey-service/src/autostart-owner';
import type { ServicePreferences } from './service-prefs';
import { messageOf, type Log } from './service-types';

export interface UnneededAutostartDeps {
  /** Whether a plugin of this Drey has a part for the service. */
  readonly hasParts: () => boolean;
  /** Whether every plugin that is switched on has started: one that failed may be the one with the part. */
  readonly pluginsUp: () => boolean;
  readonly owner: () => Promise<AutostartOwner>;
  /** Whether a service runs. */
  readonly live: () => Promise<boolean>;
  readonly preferences: Pick<ServicePreferences, 'read' | 'write'>;
  readonly log: Log;
}

/**
 * The start with Windows goes once no plugin that is switched on brings a part: it would start the service for a plugin
 * the owner switched off, or for none. The preference goes with it, so a plugin that comes back does not bring the start
 * back unasked. Another Drey's start is left alone until what it starts is gone from the disk. What fails is logged and
 * tried again at Drey's next start.
 */
export async function endUnneededAutostart({ hasParts, pluginsUp, owner, live, preferences, log }: UnneededAutostartDeps): Promise<void> {
  if (hasParts() || !pluginsUp()) {
    return;
  }
  try {
    if (await mayGo(await owner(), live, preferences)) {
      const { error } = await preferences.write({ autostart: false });
      if (error === null) {
        log('no plugin that is switched on needs Drey Service: it no longer starts with Windows');
      }
    }
  } catch (error) {
    log(`the start with Windows was not taken away: ${messageOf(error)}`, 'warn');
  }
}

async function mayGo(owner: AutostartOwner, live: UnneededAutostartDeps['live'], preferences: UnneededAutostartDeps['preferences']): Promise<boolean> {
  switch (owner) {
    case 'ours':
      return true;
    case 'gone':
      // A service that still runs has loaded those files: its Drey may be building them again.
      return !(await live());
    case 'none':
      return (await preferences.read()).autostart;
    case 'other':
      return false;
  }
}
