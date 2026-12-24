/**
 * The comment files of a vault on disk (ADR-0113), over a port, so Drey and Drey Service keep one rule: a comment
 * file changes only under the save lock of the file it belongs to, read there and written back there, and it goes
 * where that file goes. What lies under a name already belongs to nobody who moves in: it is set aside, never merged.
 */
import { MrsfSidecar } from './mrsf-sidecar';
import type { SidecarChange } from './sidecar-ops';
import { asideSidecarPathFor, reviewSidecarPathFor } from './sidecar-path';

/** The files, by absolute path. */
export interface CommentDisk {
  exists(file: string): Promise<boolean>;
  /** Rejects when the file cannot be read or is not UTF-8. */
  read(file: string): Promise<string>;
  /** Replaces or makes the file atomically. */
  write(file: string, text: string): Promise<void>;
  /** Moves a file to a free name, or to another casing of its own. */
  move(from: string, to: string): Promise<void>;
  copy(from: string, to: string): Promise<void>;
  remove(file: string): Promise<void>;
}

/** The save lock of one file, across the processes of this computer. */
export interface FileLock {
  forFile<T>(file: string, task: () => Promise<T>): Promise<T>;
}

/** One commented file on its way: its absolute paths, and what the comment file calls it afterwards. */
export interface CommentTrip {
  readonly from: string;
  readonly to: string;
  readonly toRel: string;
}

/** The commented file went (moved, deleted) and took its comments along: a change of them has no place here. */
export class CommentedFileGoneError extends Error {
  constructor() {
    super('the file these comments belong to is not there any more');
    this.name = 'CommentedFileGoneError';
  }
}

/** Why comments are not where they belong, for whoever tells the owner. */
export type CommentsLeftKind =
  /** The file moved, its comments lie where they were. */
  | 'stayed'
  /** They moved along, and a copy of them could not be removed from the old place. */
  | 'copy_left'
  /** The copy of a file has none. */
  | 'not_copied'
  /** A new file has the comments of an earlier one of its name. */
  | 'not_set_aside'
  /** Their file was deleted, they were not. */
  | 'not_removed';

/** What became of comments on their way. */
export type CommentFate = 'done' | Extract<CommentsLeftKind, 'stayed' | 'copy_left'>;

const nothing = (): Promise<void> => Promise.resolve();

export class CommentFiles {
  constructor(
    private readonly disk: CommentDisk,
    private readonly lock: FileLock,
  ) {}

  /** Changes the comment file of `file` as it stands; answers what became of it. */
  change(file: string, change: SidecarChange): Promise<'same' | 'written' | 'removed'> {
    const sidecar = reviewSidecarPathFor(file);
    return this.lock.forFile(file, async () => {
      const now = (await this.disk.exists(sidecar)) ? await this.disk.read(sidecar) : null;
      // A move takes the file first and its comments right after: a new comment file under the old name would be lost,
      // and a decision on a comment that is not here is not made.
      if (now === null && !(await this.disk.exists(file))) {
        throw new CommentedFileGoneError();
      }
      const next = change(now);
      if (next === now) {
        return 'same';
      }
      if (next === null) {
        await this.disk.remove(sidecar);
        return 'removed';
      }
      await this.disk.write(sidecar, next);
      return 'written';
    });
  }

  /**
   * `move` moves a file, and its comments go with it and name it anew; a comment file under the new name is set aside.
   * Both files' locks are held from before the move until the comments followed, so nobody makes a file under the old
   * name in between and gets them. Rejects only when `move` does; comments that could not go along lie whole where
   * they were.
   */
  carry(trip: CommentTrip, move: () => Promise<void> = nothing): Promise<CommentFate> {
    return this.both(trip, async (from, to) => {
      await move();
      return this.carryHeld(trip, from, to).catch((): CommentFate => 'stayed');
    });
  }

  private async carryHeld(trip: CommentTrip, from: string, to: string): Promise<CommentFate> {
    const self = from.toLowerCase() === to.toLowerCase();
    if (!self) {
      await this.asideHeld(trip.to);
    }
    if (!(await this.disk.exists(from))) {
      return 'done';
    }
    const fate = await this.disk.move(from, to).then(
      (): CommentFate => 'done',
      (error: unknown) => (self ? Promise.reject(error) : this.moveText(from, to)),
    );
    // They are there already: a name that could not be brought up to date is no loss.
    await this.retargetHeld(to, trip.toRel).catch(() => undefined);
    return fate;
  }

  /** {@link carry} for a copy: the source keeps its own. */
  copy(trip: CommentTrip): Promise<void> {
    return this.both(trip, async (from, to) => {
      await this.asideHeld(trip.to);
      if (await this.disk.exists(from)) {
        await this.disk.copy(from, to);
        await this.retargetHeld(to, trip.toRel);
      }
    });
  }

  /**
   * `make` writes `file` under its lock. When it is a new one, a comment file that still lies under its name is set
   * aside first: those threads are not about it. One that cannot be moved away stops nothing; `held` hears of it.
   */
  creating<T>(file: string, make: () => Promise<T>, held: () => void): Promise<T> {
    return this.lock.forFile(file, async () => {
      const clear = (await this.disk.exists(file)) || (await this.asideHeld(file).then(() => true, () => false));
      const made = await make();
      if (!clear) {
        held();
      }
      return made;
    });
  }

  /** `file` was deleted: its comments go too, by `remove`. False when they could not; they lie where they were. */
  forget(file: string, remove: (sidecar: string) => Promise<void> = (sidecar) => this.disk.remove(sidecar)): Promise<boolean> {
    const sidecar = reviewSidecarPathFor(file);
    const gone = async (): Promise<boolean> => {
      // Under the lock: a file made anew under this name meanwhile has set the comments aside already.
      if (!(await this.disk.exists(file)) && (await this.disk.exists(sidecar))) {
        await remove(sidecar);
      }
      return true;
    };
    return this.lock.forFile(file, gone).catch(() => false);
  }

  /** The comment file of `file` names it `documentPath` (MRSF §6.2); one that cannot be read stays as it is. */
  retarget(file: string, documentPath: string): Promise<void> {
    return this.lock.forFile(file, () => this.retargetHeld(reviewSidecarPathFor(file), documentPath));
  }

  /** Both files' locks, always in one order, so two moves in opposite directions never wait for each other. */
  private both<T>(trip: CommentTrip, task: (from: string, to: string) => Promise<T>): Promise<T> {
    const [first, second] = [trip.from, trip.to].sort() as [string, string];
    const run = (): Promise<T> => task(reviewSidecarPathFor(trip.from), reviewSidecarPathFor(trip.to));
    return this.lock.forFile(first, () => this.lock.forFile(second, run));
  }

  /** A file that is held open cannot be moved but can be read: the text goes along, and what may stay behind is a copy. */
  private async moveText(from: string, to: string): Promise<CommentFate> {
    await this.disk.write(to, await this.disk.read(from));
    return this.disk.remove(from).then((): CommentFate => 'done', (): CommentFate => 'copy_left');
  }

  private async asideHeld(file: string): Promise<void> {
    const orphan = reviewSidecarPathFor(file);
    if (!(await this.disk.exists(orphan))) {
      return;
    }
    let n = 1;
    while (await this.disk.exists(asideSidecarPathFor(file, n))) {
      n += 1;
    }
    await this.disk.move(orphan, asideSidecarPathFor(file, n));
  }

  private async retargetHeld(sidecar: string, documentPath: string): Promise<void> {
    const text = await this.disk.read(sidecar).catch(() => null);
    const read = text === null ? null : MrsfSidecar.parse(text);
    if (read?.ok !== true || read.sidecar.documentPath === documentPath) {
      return;
    }
    read.sidecar.setDocumentPath(documentPath);
    await this.disk.write(sidecar, read.sidecar.toString());
  }
}
