/** How the place of a package is named. A folder on the disk has its full path; the two others can never be one. Pure. */

const GITHUB = 'github.com/';
const BROUGHT = 'drey-plugin:';

export const isGithubPlace = (place: string): boolean => place.startsWith(GITHUB);
/** A skill that a plugin of Drey's own brings: `drey-plugin:<plugin>/<skill>`. */
export const isBroughtPlace = (place: string): boolean => place.startsWith(BROUGHT);
export const broughtPlace = (plugin: string, skill: string): string => `${BROUGHT}${plugin}/${skill}`;
export const partsOfBrought = (place: string): readonly string[] => place.slice(BROUGHT.length).split('/');

/** Where a skill of a package lies for the record of a chat: in no vault, so no tool of a vault finds it. */
const VAULT = 'agent-plugin:';
export const placeOfPackage = (name: string): string => `${VAULT}${name}`;
/** The name of the package; null: a vault. */
export const packageOfPlace = (vaultId: string | undefined): string | null => (vaultId?.startsWith(VAULT) === true ? vaultId.slice(VAULT.length) : null);

/** The same for a folder he connected, whose use is a right of a profile; that of his skills, wherever they come from, is none. */
export const folderOfPlace = (vaultId: string | undefined): string | null => {
  const name = packageOfPlace(vaultId);
  return name === null || isGithubPlace(name) || isBroughtPlace(name) ? null : name;
};
