/** What Drey's memory holds, whichever of the two compartments it lies in. Types and one error; no Node module here. */

/** `owner`: lines about him, for all workspaces. `project`: entries of one workspace. */
export type MemoryAbout = 'owner' | 'project';

export interface MemoryItem {
  readonly id: string;
  readonly about: MemoryAbout;
  /** One line. */
  readonly title: string;
  /** The whole text; for a line about the owner the same as its title. */
  readonly text: string;
  /** `YYYY-MM-DD`; '' = a line written by hand names none. */
  readonly date: string;
  /** `owner`: his own words. `pia`: hers, which he confirmed. `agents`: a run or a persona of the crew. */
  readonly by: 'owner' | 'pia' | 'agents';
  /** Marked *Always*: it never leaves to make room. */
  readonly always?: true;
  /** The day it left, for one that did. */
  readonly left?: string;
}

/** Whose words are stored: said in a conversation, written on the Memory page, or Pia's, which he confirmed. */
export type MemoryWords = 'said' | 'written' | 'confirmed';

/** Why an item left: he deleted it, a newer one took its place, or he took back what was just kept. */
export type MemoryLeft = 'deleted' | 'replaced' | 'undone';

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
}

/** `gone`: not there any more. `unreadable`: the file would lose something. `full`: every line is marked *Always*. `empty`, `long`: the text. */
export type MemoryRefusal = 'gone' | 'unreadable' | 'full' | 'empty' | 'long';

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
