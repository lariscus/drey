/**
 * IPC contract, the Memory page in the settings (ADR-0208; `shared/ipc-api.ts` is the barrel): what Pia remembers about
 * the owner and about the project in front, for him to read, change, delete and bring back.
 */
import type { MemoryAbout, MemoryItem, MemoryRefusal } from '../../packages/workspace/src/memory/stores/memory-store';

export interface MemoryPageLine extends MemoryItem {
  /** Only a model that may read private folders gets it. */
  readonly private: boolean;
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
export type MemoryPageRef = Pick<MemoryPageLine, 'id' | 'about' | 'private'>;

export type MemoryPageReply = { readonly ok: true } | { readonly ok: false; readonly why: MemoryRefusal };

export interface MemoryIpc {
  /** About him first, then the project in front; a part that has no place is not there. */
  listMemory(): Promise<readonly MemoryPagePart[]>;
  changeMemory(line: MemoryPageRef, words: { readonly title?: string; readonly text: string }): Promise<MemoryPageReply>;
  deleteMemory(line: MemoryPageRef): Promise<MemoryPageReply>;
  restoreMemory(line: MemoryPageRef): Promise<MemoryPageReply>;
  /** Returns the unsubscribe. */
  onMemoryChanged(listener: () => void): () => void;
}
