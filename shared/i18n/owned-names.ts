/**
 * The facade a plugin gets: the standing names (`{pia}`) it sets hold while it runs. When it ends, by a switch, a
 * failed start or a stop, each name it set goes back to the owner's or the shipped one, and a name it still sets afterwards (a read
 * that lands late) changes nothing. Both plugin hosts hand it out.
 */
import type { I18nInstance } from './facade';
import type { StandingNames } from './types';

export function withOwnedNames(i18n: I18nInstance, track: (letGo: () => void) => unknown, set: (names: StandingNames) => void = i18n.setNames): I18nInstance {
  const held = new Set<string>();
  let state: 'idle' | 'tracked' | 'over' = 'idle';
  const letGo = (): void => {
    state = 'over';
    i18n.setNames(Object.fromEntries([...held].map((slot) => [slot, null])));
  };
  return {
    ...i18n,
    setNames: (names) => {
      if (state === 'idle') {
        state = 'tracked';
        track(letGo); // after the plugin's end this lets go at once
      }
      if (state === 'over') {
        return;
      }
      Object.keys(names).forEach((slot) => held.add(slot));
      set(names);
    },
  };
}
