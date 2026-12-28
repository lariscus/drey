import * as path from 'node:path';
import { MEMORY_DIR } from '../../packages/workspace/src/memory/memory-entry';
import { NoteLocks } from '../../packages/workspace/src/note-history/note-locks';
import { workspacesUnread, type RegisteredWorkspace, type RuledWorkspace } from '../../packages/workspace/src/registered';
import { decideAccess } from '../../shared/vault-tools';
import type { ReadPoint } from '../access/read-point';
import { MemoryCommits } from './memory-commits';
import { MemoryPage } from './memory-page';
import { MemoryPlaces, type MemoryProject } from './memory-places';
import { PiaMemory } from './pia-memory';

export interface CreateMemoryDeps {
  readonly newWorkspacesIn: () => string | null;
  readonly workspaces: () => readonly RuledWorkspace[];
  readonly readPoint: Pick<ReadPoint, 'access'>;
  /** The home of Drey Service: Crew takes its locks there, and both write the same files. */
  readonly serviceHome: string;
  readonly gitProgram: () => Promise<string>;
  readonly changed: () => void;
  readonly log: (message: string) => void;
}

/** Pia's memory, for the chats and for the settings (ADR-0208). */
export function createMemory(deps: CreateMemoryDeps): { readonly memory: PiaMemory; readonly page: MemoryPage } {
  const locks = new NoteLocks(path.join(deps.serviceHome, 'locks'));
  const places = new MemoryPlaces({
    root: deps.newWorkspacesIn,
    project: (id) => projectOf(deps, id),
    alone: (name, task) => locks.forName(name, task),
    now: () => new Date(),
    commits: new MemoryCommits(deps.gitProgram, deps.log),
  });
  return { memory: new PiaMemory({ places, changed: deps.changed, log: deps.log }), page: new MemoryPage(places, deps.changed) };
}

/** The notes folder that is nothing else is no project, so it has no memory of its own. */
function projectOf({ workspaces, readPoint }: CreateMemoryDeps, id: string | undefined): MemoryProject | null {
  const all = workspaces();
  const found = workspacesUnread(all) ? undefined : all.find((one: RegisteredWorkspace) => (id === undefined ? one.active && one.notes !== 'only' : one.id === id));
  const main = found?.sources.find(({ kind }) => kind === 'main');
  if (found === undefined || main === undefined || !main.exists) {
    return null;
  }
  const right = decideAccess(readPoint.access(false), main.vaultId, MEMORY_DIR);
  return { id: found.id, name: found.name, folder: main.path, vaultId: main.vaultId, right: right === 'none' ? 'closed' : right === 'local' ? 'private' : 'open' };
}
