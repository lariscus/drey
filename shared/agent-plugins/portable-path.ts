/**
 * The names and paths of a repository, checked before anything works with them: on every system each has to mean one
 * file below the folder of its skill, for an agent may get the files written there. Pure.
 */

/** Names Windows keeps for devices, with any ending. */
const RESERVED = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[\d¹²³])(?:\.|$)/i;

/** One file's or folder's name: no step up (`..`), no drive, no other separator, nothing Windows writes in another way. */
export const isPortableName = (name: string): boolean => name !== '' && !/[\u0000-\u001f\u007f<>:"\\|?*]/.test(name) && !/[. ]$/.test(name) && !RESERVED.test(name);

/** `/`-separated, below a folder. */
export const isPortablePath = (path: string): boolean => path.split('/').every(isPortableName);

/** What a name is where letter case and the form of an accent make no difference. */
export const portableKey = (path: string): string => path.normalize('NFC').toLowerCase();

/** The first path that another computer would put in the place of an earlier one; null: each has its own. */
export function collidingPath(paths: readonly string[]): string | null {
  const spelled = new Map<string, string>();
  for (const path of paths) {
    const parts = path.split('/');
    for (const place of parts.map((_, i) => parts.slice(0, i + 1).join('/'))) {
      const key = portableKey(place);
      if ((spelled.get(key) ?? place) !== place) {
        return path;
      }
      spelled.set(key, place);
    }
  }
  return null;
}
