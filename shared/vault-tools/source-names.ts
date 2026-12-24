/**
 * The names of what a conversation read from others (ADR-0152), as they may stand in a file: the reason of a suggestion
 * lies beside the note, where a reader without the *Private* flag finds it. So the name of a *Private* folder, or of a
 * conversation's record, is left out there. A question to the owner names every source.
 */
import { DEFAULT_CHATS_DIR } from '../structural-folders';
import { fromPrivate, hasPrivateRule, type VaultAccess } from './access';
import { isConversationRecord } from './conversation-record';
import { foreignSourceName } from './foreign';

/** What stands for such a name. */
export const PRIVATE_SOURCE = 'a private folder';

interface NamedVault {
  readonly id: string;
  readonly name: string;
  readonly chatsDir?: string;
}

/** The part of `source` below `name`; null when it is no source of that name. */
function below(source: string, name: string): string | null {
  const own = foreignSourceName(name);
  return source === own ? '' : own !== '' && source.startsWith(`${own}/`) ? source.slice(own.length + 1) : null;
}

/** Whether `source` names a place that is *Private*. A place that cannot be told, or whose name was cut, counts as one. */
function isPrivateSource(access: VaultAccess | undefined, vaults: readonly NamedVault[], source: string): boolean {
  if (source.endsWith('…')) {
    return true;
  }
  const named = vaults.flatMap(({ id, name, chatsDir }) => {
    const names = [name, access?.privateRights?.[id]?.source ?? name];
    return names.flatMap((one) => {
      const path = below(source, one);
      return path === null ? [] : [{ id, path, chatsDir: chatsDir ?? DEFAULT_CHATS_DIR }];
    });
  });
  return named.length === 0 ? source.includes('/') : named.some(({ id, path, chatsDir }) => fromPrivate(access, id, path) || isConversationRecord(path, chatsDir));
}

/** `sources` as a file may name them. */
export function sourcesForFile(sources: readonly string[], access: VaultAccess | undefined, vaults: readonly NamedVault[]): readonly string[] {
  return hasPrivateRule(access) ? [...new Set(sources.map((source) => (isPrivateSource(access, vaults, source) ? PRIVATE_SOURCE : source)))] : sources;
}
