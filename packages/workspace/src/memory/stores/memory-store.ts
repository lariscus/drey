/** What Drey's memory holds, whichever of the two compartments it lies in. Types and one error; no Node module here. */
import type { MemoryAbout, MemoryItem, MemoryRefusal, MemoryWords } from '../../../../../shared/memory-item';

export type { MemoryAbout, MemoryItem, MemoryRefusal, MemoryWords };

/** Why an item left: he deleted it, a newer one took its place, or he took back what was just kept. */
export type MemoryLeft = 'deleted' | 'replaced' | 'undone';

/** His word on a correction: it takes the old one's place, both stay, or it goes. */
export type CorrectionWord = 'replace' | 'both' | 'drop';

/** One compartment in one folder. Each change reads the files again and is done alone, across the processes of this computer. */
export interface MemoryStore {
  /** In the order they are shown: what matters most first. Rejects when the files are there and cannot be read. */
  list(): Promise<readonly MemoryItem[]>;
  /** What left, the newest first. */
  removed(): Promise<readonly MemoryItem[]>;
  /** `already`: the same words stand there, nothing was written. */
  keep(text: string, words: MemoryWords): Promise<{ readonly item: MemoryItem; readonly already: boolean }>;
  change(id: string, words: { readonly title?: string; readonly text: string }): Promise<MemoryItem>;
  /** Answers the item under the id it has among the removed ones. `by`: the id of what took its place. */
  remove(id: string, why: MemoryLeft, by?: string): Promise<MemoryItem>;
  restore(id: string): Promise<MemoryItem>;
  /** The ones that say another is wrong, where only he may take that one out: both stand until he decides. Absent: never. */
  corrections?(): Promise<readonly { readonly entry: { readonly id: string }; readonly old: { readonly title: string } }[]>;
  /** `gone` where it is no such one any more, also when its entry still stands. */
  settle?(id: string, how: CorrectionWord): Promise<void>;
}

export class MemoryRefused extends Error {
  constructor(
    readonly why: MemoryRefusal,
    message: string,
  ) {
    super(message);
    this.name = 'MemoryRefused';
  }
}

/** Runs one read and write with nobody else in between (`NoteLocks.forName`). */
export type MemoryAlone = <T>(name: string, task: () => Promise<T>) => Promise<T>;

/** The files of one folder. A name may hold one `/`. */
export interface MemoryFiles {
  readonly folder: string;
  /** Null when there is none; rejects when it is there and is not UTF-8 or cannot be read. */
  read(name: string): Promise<string | null>;
  /** The names of the files in `sub`; none when it is not there. */
  names(sub?: string): Promise<readonly string[]>;
  /** Makes the folders it needs. */
  write(name: string, text: string): Promise<void>;
  remove(name: string): Promise<void>;
}

export const today = (now: Date): string => now.toISOString().slice(0, 10);
