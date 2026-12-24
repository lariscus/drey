import type { ServicePart } from '../../../shared/plugin-api/service-part';
import type { SharedSettings } from './part-settings';
import { HOME_OWNER_KEY, isShellKey } from './shell-keys';

export { HOME_OWNER_KEY };

/** A part that asks for the home of the service, with the settings it kept there before the home remembered its owner (one that ends with a dot: all that begin so). */
export interface HomeClaim {
  readonly id: string;
  readonly homeKeys?: readonly string[];
}

export interface HomeGrants {
  readonly owner: string | null;
  /** By id, why the part cannot have it. */
  readonly refused: ReadonlyMap<string, string>;
}

const PART_KEY = /^part\./;

const noted = (config: Readonly<Record<string, unknown>>): string | null => {
  const id = config[HOME_OWNER_KEY];
  return typeof id === 'string' && id !== '' ? id : null;
};

/**
 * Which of the parts that ask for the service's home has it, by the settings that lie there. The one the home remembers,
 * also while that part is not there. A home without the note is from before it: then the one that knows settings lying
 * there, if it is one alone. Only a home nobody has written to goes to the first. `file` is what the owner is told to
 * write the note into, where nothing tells whose the home is.
 */
export function homeGrants(config: Readonly<Record<string, unknown>>, claims: readonly HomeClaim[], file: string): HomeGrants {
  const given = (owner: string | null, why: string, wayOut: (id: string) => string = () => ''): HomeGrants => ({
    owner: claims.some(({ id }) => id === owner) ? owner : null,
    refused: new Map(claims.filter(({ id }) => id !== owner).map(({ id }) => [id, `"${id}" cannot have the home of Drey Service: ${why}${wayOut(id)}`])),
  });
  const note = noted(config);
  if (note !== null) {
    return given(note, `it belongs to the part "${note}"`);
  }
  const byHand = (id: string): string => `. If they are its own, end Drey Service and add "${HOME_OWNER_KEY}": "${id}" to ${file}`;
  const lying = Object.keys(config).filter((key) => !isShellKey(key) && !PART_KEY.test(key));
  const knowing = claims.filter(({ homeKeys }) => homeKeys?.some((key) => lying.some((one) => (key.endsWith('.') ? one.startsWith(key) : one === key))) === true);
  if (knowing.length > 1) {
    return given(null, `${knowing.map(({ id }) => `"${id}"`).join(' and ')} both know the settings that lie there`, byHand);
  }
  const owner = knowing[0]?.id ?? (lying.length === 0 ? claims[0]?.id : undefined);
  return owner === undefined ? given(null, 'settings of another part lie there', byHand) : given(owner, `it belongs to the part "${owner}"`);
}

/** The owner the home remembers; the first of `parts` that asks for the home becomes it, and is written down before it starts. */
export async function rememberedOwner(config: Pick<SharedSettings, 'get' | 'set'>, parts: readonly ServicePart[]): Promise<string | null> {
  const known = noted({ [HOME_OWNER_KEY]: await config.get(HOME_OWNER_KEY) });
  const first = parts.find((part) => part.ownsHome === true)?.id ?? null;
  if (known === null && first !== null) {
    await config.set(HOME_OWNER_KEY, first);
  }
  return known ?? first;
}
