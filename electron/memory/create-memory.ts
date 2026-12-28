import * as path from 'node:path';
import { MEMORY_DIR } from '../../packages/workspace/src/memory/memory-entry';
import { FolderFiles } from '../../packages/workspace/src/memory/stores/folder-files';
import { MemoryCommits } from '../../packages/workspace/src/memory/stores/memory-commits';
import type { MemoryAlone } from '../../packages/workspace/src/memory/stores/memory-store';
import { OwnerTicks } from '../../packages/workspace/src/memory/stores/owner-ticks';
import { NoteLocks } from '../../packages/workspace/src/note-history/note-locks';
import { workspacesUnread, type RegisteredWorkspace, type RuledWorkspace } from '../../packages/workspace/src/registered';
import { decideAccess } from '../../shared/vault-tools';
import type { ProposedMemories } from '../../shared/plugin-api';
import type { ReadPoint } from '../access/read-point';
import { memoryGit } from './memory-git';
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
  /** The lines a plugin keeps back until the owner says yes. */
  readonly proposed: () => ProposedMemories | undefined;
  readonly log: (message: string) => void;
}

/** Pia's memory, for the chats and for the settings (ADR-0208). */
export function createMemory(deps: CreateMemoryDeps): { readonly memory: PiaMemory; readonly page: MemoryPage } {
  const lockDir = path.join(deps.serviceHome, 'locks');
  const locks = new NoteLocks(lockDir);
  const alone: MemoryAlone = (name, task) => locks.forName(name, task);
  const places = new MemoryPlaces({
    root: deps.newWorkspacesIn,
    project: (id) => projectOf(deps, id),
    alone,
    now: () => new Date(),
    commits: new MemoryCommits({ git: memoryGit(deps.gitProgram), locks: lockDir, alone, log: deps.log }),
    ticks: new OwnerTicks(new FolderFiles(deps.serviceHome), alone),
  });
  return { memory: new PiaMemory({ places, changed: deps.changed, log: deps.log }), page: new MemoryPage(places, deps.changed, deps.proposed) };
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
