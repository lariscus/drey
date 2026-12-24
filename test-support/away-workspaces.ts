/**
 * What Drey hands its other programs (`listWorkspaces`) in the scenes of a workspace whose file is out of reach.
 * `electron/workspace/workspace-away.spec.ts` holds Drey to it, the crew's `away-workspaces.spec.ts` runs the crew's
 * readers over it. Workspaces `one` and `two` share the folder `app`; `one` marks it *Deny* and never reads `*.sql`;
 * `two` is active. Without the colour, icon, purpose, ticket store and vault names, which no reader judges by.
 */
import * as path from 'node:path';
import type { RegisteredSource, RuledWorkspace } from '../packages/workspace/src/registered';

export type SentWorkspace = Omit<RuledWorkspace, 'color' | 'icon' | 'purpose' | 'ticketStore' | 'sources'> & { readonly sources: readonly RegisteredSource[] };

export interface SentScenes {
  /** The file of `one` is out of reach, its drive away (`there` false) or the file alone. */
  away(there: boolean): SentWorkspace[];
  /** The file of `one` reads again, its lists taken out and a language put in. */
  readAgain(): SentWorkspace[];
  /** Out of reach again after that. */
  awayUnmarked(): SentWorkspace[];
  /** `app` located at `app2`, which `two` holds too, and a folder of `one` renamed to `moved`; the drive away. */
  located(): SentWorkspace[];
  /** `one` holds a link that leads to `real`, which `two` holds too; the drive away. */
  linked(): SentWorkspace[];
  /** The drive is away and this device remembers nothing of `one`. */
  unremembered(): SentWorkspace[];
}

type Entry = Partial<RegisteredSource> & { readonly name: string; readonly path: string };

const MARKS = { pia: { default: 'ask', sources: { app: 'none' } }, deny: ['*.sql'] } as const;
const UNREADABLE = { piaUnreadable: true, denyUnreadable: true, foreignUnreadable: true } as const;

/** `root` holds the folders; `vaultId` answers the vault id of a folder. */
export function sentScenes(root: string, vaultId: (folder: string) => string): SentScenes {
  const at = (...parts: string[]): string => path.join(root, ...parts);
  const source = (entry: Entry, i: number): RegisteredSource => ({ kind: i === 0 ? 'main' : 'folder', vaultId: vaultId(entry.path), exists: true, ...entry });
  const workspace = (id: string, lists: Partial<SentWorkspace>, entries: readonly Entry[]): SentWorkspace => ({
    id,
    name: id,
    active: id === 'two',
    definitionFile: at(id, '.drey', 'workspace.md'),
    pia: { default: 'ask' },
    ...lists,
    sources: entries.map(source),
  });
  const app: Entry = { name: 'app', path: at('app') };
  const main = (id: string, there = true): Entry => ({ name: id, path: at(id), exists: there });
  const two = (...more: Entry[]): SentWorkspace => workspace('two', {}, [main('two'), app, ...more]);
  const shut = { ...MARKS, ...UNREADABLE };
  return {
    away: (there) => [workspace('one', shut, [main('one', there), app]), two()],
    readAgain: () => [workspace('one', { language: 'de' }, [main('one'), app]), two()],
    awayUnmarked: () => [workspace('one', UNREADABLE, [main('one', false), app]), two()],
    located: () => [
      workspace('one', shut, [main('one', false), { name: 'app', path: at('app2') }, { name: 'inner', path: at('one', 'moved'), exists: false }]),
      two({ name: 'app2', path: at('app2') }),
    ],
    linked: () => [
      workspace('one', shut, [main('one', false), app, { name: 'link', path: at('one', 'link'), exists: false, real: at('real') }]),
      two({ name: 'real', path: at('real') }),
    ],
    unremembered: () => [workspace('one', UNREADABLE, [main('one', false)]), two()],
  };
}
