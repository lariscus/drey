import * as path from 'node:path';
import { MEMORY_DIR } from '../../packages/workspace/src/memory/memory-entry';
import { FolderFiles } from '../../packages/workspace/src/memory/stores/folder-files';
import type { MemoryAbout, MemoryAlone, MemoryStore } from '../../packages/workspace/src/memory/stores/memory-store';
import { OWNER_MEMORY_DIR, OwnerMemory } from '../../packages/workspace/src/memory/stores/owner-memory';
import { ProjectMemory } from '../../packages/workspace/src/memory/stores/project-memory';

/** A workspace as the memory needs it. */
export interface MemoryProject {
  readonly id: string;
  readonly name: string;
  readonly folder: string;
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
  readonly store: MemoryStore;
}

export interface PlacesDeps {
  /** The folder new workspaces are made in; null: the owner has none. */
  readonly root: () => string | null;
  /** The workspace with that id; undefined asked: the open one. Null: there is none. */
  readonly project: (id?: string) => MemoryProject | null;
  readonly alone: MemoryAlone;
  readonly now: () => Date;
}

/**
 * Beside the owner's own lines, never in the project: the agents of a run read the project's folder and it is committed
 * there, so what a chat learned from something private would reach every model.
 */
const PRIVATE_DIR = 'private';

/** Where the memory lies: his lines beside the workspaces, a project's entries in its main folder. */
export class MemoryPlaces {
  constructor(private readonly deps: PlacesDeps) {}

  project(id?: string): MemoryProject | null {
    return this.deps.project(id);
  }

  /** The open places first. A project that is private as a whole keeps everything in its own folder. */
  of(project: MemoryProject | null): readonly MemoryPlace[] {
    const root = this.deps.root();
    const own = root === null ? null : path.join(root, ...OWNER_MEMORY_DIR.split('/'));
    const hidden = own === null ? null : path.join(own, PRIVATE_DIR);
    return [
      ...(own === null ? [] : [this.owner(own, false)]),
      ...(project === null ? [] : [this.entries(path.join(project.folder, ...MEMORY_DIR.split('/')), project.right === 'private', project.right === 'closed')]),
      ...(hidden === null ? [] : [this.owner(hidden, true)]),
      ...(hidden === null || project === null || project.right !== 'open' ? [] : [this.entries(path.join(hidden, 'projects', encodeURIComponent(project.id)), true)]),
    ];
  }

  private owner(folder: string, isPrivate: boolean): MemoryPlace {
    return { about: 'owner', private: isPrivate, closed: false, folder, store: new OwnerMemory(new FolderFiles(folder), this.deps.alone, this.deps.now) };
  }

  private entries(folder: string, isPrivate: boolean, closed = false): MemoryPlace {
    return { about: 'project', private: isPrivate, closed, folder, store: new ProjectMemory(new FolderFiles(folder), this.deps.alone, this.deps.now) };
  }
}
