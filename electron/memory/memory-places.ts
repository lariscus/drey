import * as path from 'node:path';
import { MEMORY_DIR } from '../../packages/workspace/src/memory/memory-entry';
import { FolderFiles } from '../../packages/workspace/src/memory/stores/folder-files';
import type { MemoryCommits } from '../../packages/workspace/src/memory/stores/memory-commits';
import type { MemoryAbout, MemoryAlone, MemoryStore } from '../../packages/workspace/src/memory/stores/memory-store';
import { OWNER_MEMORY_DIR, OwnerMemory } from '../../packages/workspace/src/memory/stores/owner-memory';
import type { OwnerTicks } from '../../packages/workspace/src/memory/stores/owner-ticks';
import { ProjectMemory } from '../../packages/workspace/src/memory/stores/project-memory';

/** A workspace as the memory needs it. */
export interface MemoryProject {
  readonly id: string;
  readonly name: string;
  readonly folder: string;
  /** The vault that folder is. */
  readonly vaultId: string;
  /** What the owner's rules say about its memory folder: `private` for models that may read private things, `closed` for none. */
  readonly right: 'open' | 'private' | 'closed';
}

/** One compartment, or the private part of one. */
export interface MemoryPlace {
  readonly about: MemoryAbout;
  readonly private: boolean;
  /** Closed to every model; the owner's own page still shows it. */
  readonly closed: boolean;
  readonly folder: string;
  /** What the ids of its lines begin with outside; '' in an open place. */
  readonly mark: string;
  /** The vault it lies in, for a project's own folder. */
  readonly vaultId?: string;
  readonly store: MemoryStore;
}

export interface PlacesDeps {
  /** The folder new workspaces are made in; null: the owner has none. */
  readonly root: () => string | null;
  /** The workspace with that id; undefined asked: the open one. Null: there is none. */
  readonly project: (id?: string) => MemoryProject | null;
  readonly alone: MemoryAlone;
  readonly now: () => Date;
  /** Absent: nothing is committed. */
  readonly commits?: Pick<MemoryCommits, 'commit'>;
  /** What he ticked for a reviewer or a tester. Absent: nothing is. */
  readonly ticks?: Pick<OwnerTicks, 'of'>;
}

/**
 * Beside the owner's own lines, never in the project: the agents of a run read the project's folder and it is committed
 * there, so what a chat learned from something private would reach every model.
 */
const PRIVATE_DIR = 'private';
/** No id of a store holds a colon. */
export const PRIVATE_MARK = 'private:';

/** Where the memory lies: his lines beside the workspaces, a project's entries in its main folder. */
export class MemoryPlaces {
  constructor(private readonly deps: PlacesDeps) {}

  /** Null asked: none. */
  project(id?: string | null): MemoryProject | null {
    return id === null ? null : this.deps.project(id);
  }

  /** The open places first. A project that is private as a whole keeps everything in its own folder. */
  of(project: MemoryProject | null): readonly MemoryPlace[] {
    const root = this.deps.root();
    const own = root === null ? null : path.join(root, ...OWNER_MEMORY_DIR.split('/'));
    const hidden = own === null ? null : path.join(own, PRIVATE_DIR);
    return [
      ...(own === null ? [] : [this.owner(own, false)]),
      ...(project === null ? [] : [this.shared(project)]),
      ...(hidden === null ? [] : [this.owner(hidden, true)]),
      ...(hidden === null || project === null || project.right !== 'open' ? [] : [this.hidden(path.join(hidden, 'projects', encodeURIComponent(project.id)))]),
    ];
  }

  private owner(folder: string, isPrivate: boolean): MemoryPlace {
    return { about: 'owner', private: isPrivate, closed: false, folder, mark: isPrivate ? PRIVATE_MARK : '', store: new OwnerMemory(new FolderFiles(folder), this.deps.alone, this.deps.now) };
  }

  /** The entries in the project's main folder, which its agents read too. */
  private shared({ id, folder: main, right, vaultId }: MemoryProject): MemoryPlace {
    const folder = path.join(main, ...MEMORY_DIR.split('/'));
    const store = new ProjectMemory(new FolderFiles(folder), this.deps.alone, this.deps.now, {
      changed: async (what) => this.deps.commits?.commit(main, `Workspace memory: ${what}`),
      ...(this.deps.ticks === undefined ? {} : { ticks: this.deps.ticks.of(id) }),
    });
    return { about: 'project', private: right === 'private', closed: right === 'closed', folder, mark: '', vaultId, store };
  }

  private hidden(folder: string): MemoryPlace {
    return { about: 'project', private: true, closed: false, folder, mark: PRIVATE_MARK, store: new ProjectMemory(new FolderFiles(folder), this.deps.alone, this.deps.now) };
  }
}
