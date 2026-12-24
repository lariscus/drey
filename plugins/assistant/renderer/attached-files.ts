/**
 * What is attached to the next message of the Assistant's chat (split from `message-parts.ts`, req-940): the vault's
 * files, unsaved tabs and images, under the note that was open when they were attached ('' when none was). Session
 * state, capped per question.
 */
import { MAX_EXTRA_FILES, MAX_IMAGES } from '../shared/ask.js';

/**
 * An attached unsaved scratch tab (e.g. the search summary). The live buffer rides at send time; each send also
 * snapshots the current text under `.drafts/` so follow-up replays — which re-read attachments from the vault — keep
 * the context after the tab is closed.
 */
export interface ScratchChip {
  /** The open tab's document path (e.g. `search-summary.md`). */
  docPath: string;
  /** The `.drafts/` snapshot written on the last send; null until then. */
  snapshotPath: string | null;
}

/** Whether an attachment was taken; a refusal says why. */
export interface Attached {
  readonly ok: boolean;
  readonly reason?: string;
}

const TAKEN: Attached = { ok: true };
const TWICE: Attached = { ok: false, reason: 'Already attached.' };

/** `key` names the note they are kept under; `changed` hears of every change. */
export class AttachedFiles {
  private readonly filesOf = new Map<string, readonly string[]>();
  private readonly scratchOf = new Map<string, readonly ScratchChip[]>();
  private readonly imagesOf = new Map<string, readonly string[]>();

  constructor(
    private readonly key: () => string,
    private readonly changed: () => void,
  ) {}

  files(): readonly string[] {
    return this.filesOf.get(this.key()) ?? [];
  }

  scratch(): readonly ScratchChip[] {
    return this.scratchOf.get(this.key()) ?? [];
  }

  images(): readonly string[] {
    return this.imagesOf.get(this.key()) ?? [];
  }

  addFile(path: string): Attached {
    if (this.files().includes(path)) {
      return TWICE;
    }
    if (this.files().length >= MAX_EXTRA_FILES) {
      return tooMany(MAX_EXTRA_FILES, 'files');
    }
    return this.keep(this.filesOf, [...this.files(), path]);
  }

  addScratch(docPath: string): Attached {
    if (this.scratch().some((chip) => chip.docPath === docPath)) {
      return TWICE;
    }
    // Files and scratch tabs share the per-question cap.
    if (this.files().length + this.scratch().length >= MAX_EXTRA_FILES) {
      return tooMany(MAX_EXTRA_FILES, 'files');
    }
    return this.keep(this.scratchOf, [...this.scratch(), { docPath, snapshotPath: null }]);
  }

  addImage(path: string): Attached {
    if (this.images().includes(path)) {
      return TWICE;
    }
    if (this.images().length >= MAX_IMAGES) {
      return tooMany(MAX_IMAGES, 'images');
    }
    return this.keep(this.imagesOf, [...this.images(), path]);
  }

  removeFile(path: string): void {
    this.drop(this.filesOf, (one) => one === path);
  }

  removeScratch(docPath: string): void {
    this.drop(this.scratchOf, (one) => one.docPath === docPath);
  }

  removeImage(path: string): void {
    this.drop(this.imagesOf, (one) => one === path);
  }

  private keep<T>(kept: Map<string, readonly T[]>, next: readonly T[]): Attached {
    kept.set(this.key(), next);
    this.changed();
    return TAKEN;
  }

  private drop<T>(kept: Map<string, readonly T[]>, gone: (one: T) => boolean): void {
    const all = kept.get(this.key()) ?? [];
    if (all.some(gone)) {
      this.keep(kept, all.filter((one) => !gone(one)));
    }
  }
}

function tooMany(most: number, what: string): Attached {
  return { ok: false, reason: `At most ${most} ${what} per question.` };
}
