/**
 * IPC contract, the Memory page in the settings (ADR-0208; `shared/ipc-api.ts` is the barrel): what Pia remembers about
 * the owner and about the project in front, for him to read, change, delete and bring back.
 */
import type { MemoryAbout, MemoryItem, MemoryRefusal } from '../memory-item';

export interface MemoryPageLine extends MemoryItem {
  /** Only a model that may read private folders gets it. */
  readonly private: boolean;
  /** The id of the workspace an entry about a project lies in: another one may be in front when he presses. */
  readonly project?: string;
}

export interface MemoryPagePart {
  readonly about: MemoryAbout;
  /** The project's name; '' for the lines about him. */
  readonly name: string;
  /** The folder, for *Show in folder*. */
  readonly folder: string;
  readonly lines: readonly MemoryPageLine[];
  readonly removed: readonly MemoryPageLine[];
  /** Why a file of it cannot be read; what can be is shown all the same. */
  readonly problem?: string;
}

/** Which line: an id can stand in the open and in the private part. */
export type MemoryPageRef = Pick<MemoryPageLine, 'id' | 'about' | 'private' | 'project'>;

export type MemoryPageReply = { readonly ok: true } | { readonly ok: false; readonly why: MemoryRefusal };

/** Something that is not decided: a `correction` stands beside the line it would replace, a `proposed` line is not kept yet and lies in a plugin. */
export interface MemoryWaiting {
  readonly kind: 'correction' | 'proposed';
  readonly id: string;
  readonly private: boolean;
  /** The id of the workspace a correction lies in. */
  readonly project?: string;
  readonly title: string;
  /** '' = the title says it all. */
  readonly text: string;
  /** `YYYY-MM-DD` */
  readonly date: string;
  /** The title of the line a correction would replace. */
  readonly replaces?: string;
  /** Where a proposed line comes from. */
  readonly from?: string;
}

export type MemoryWaitingRef = Pick<MemoryWaiting, 'kind' | 'id' | 'private' | 'project'>;

/** `other`: the plugin that keeps the line says why. */
export type MemorySettled = MemoryPageReply | { readonly ok: false; readonly why: 'other'; readonly reason: string };

export interface MemoryIpc {
  /** About him first, then the project in front; a part that has no place is not there. */
  listMemory(): Promise<readonly MemoryPagePart[]>;
  changeMemory(line: MemoryPageRef, words: { readonly title?: string; readonly text: string }): Promise<MemoryPageReply>;
  deleteMemory(line: MemoryPageRef): Promise<MemoryPageReply>;
  restoreMemory(line: MemoryPageRef): Promise<MemoryPageReply>;
  /** What waits for his word, about him and about the project in front. */
  waitingMemory(): Promise<readonly MemoryWaiting[]>;
  /** Keep: a correction takes the old line's place, a proposed line is kept. Else it goes. `gone`: it is decided already. */
  settleMemory(line: MemoryWaitingRef, keep: boolean): Promise<MemorySettled>;
  /** Returns the unsubscribe. */
  onMemoryChanged(listener: () => void): () => void;
}
