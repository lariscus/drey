import type { WorkspaceView } from '../../../shared/ipc-api';

/** The default colour of a workspace that names none. */
export const DEFAULT_WORKSPACE_COLOR = '#8ecbef';

const SIGN = /[\p{L}\p{N}]/gu;

/** The first letter or digit of the name, upper-cased; `?` when it has none. */
export function workspaceInitial(name: string): string {
  return (name.match(SIGN)?.[0] ?? '?').toUpperCase();
}

/** The name's first two letters or digits, `Tr`. */
function twoLetters(name: string): string {
  return workspaceInitial(name) + (name.match(SIGN)?.[1] ?? '').toLowerCase();
}

/** The first letters of its first two words, `TB`; two letters of the only word when there is one. */
function twoWords(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '');
  return words.length < 2 ? twoLetters(name) : workspaceInitial(words[0]!) + workspaceInitial(words[1]!);
}

/**
 * What stands on each workspace's tile, by id: one letter, and two where it would stand on another tile as well. Two
 * that begin with the same two letters are told apart by their words. A tile with an emoji of its own shows no letter.
 */
export function workspaceLetters(workspaces: readonly Pick<WorkspaceView, 'id' | 'name' | 'icon'>[]): ReadonlyMap<string, string> {
  const lettered = workspaces.filter((view) => view.icon === '');
  const isShared = (of: (name: string) => string, name: string): boolean => lettered.filter((view) => of(view.name) === of(name)).length > 1;
  return new Map(workspaces.map(({ id, name, icon }) => {
    if (icon !== '' || !isShared(workspaceInitial, name)) {
      return [id, workspaceInitial(name)];
    }
    return [id, isShared(twoLetters, name) ? twoWords(name) : twoLetters(name)];
  }));
}
