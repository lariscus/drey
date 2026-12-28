/**
 * Pia's memory (SDK 1.270, ADR-0208): what she knows about the owner, for all workspaces, and about a project, in its
 * main folder. The memory is Drey's. A plugin asks for it here, and the Memory page in the settings shows the same.
 * A run outside Drey reads and writes the same files through the stores in `packages/workspace/src/memory`.
 */
import type { MemoryAbout, MemoryItem, MemoryRefusal, MemoryWords } from '../memory-item';

export type { MemoryAbout, MemoryItem, MemoryRefusal, MemoryWords };

/** Who asks, and where. */
export interface MemoryReader {
  /** Whether the model may read private folders. What is private is neither given nor named to one that may not. */
  readonly mayReadPrivate: boolean;
  /** The workspace meant, by its id; absent = the one the running turn belongs to, else the one in front; null = none. */
  readonly project?: string | null;
}

export interface MemoryLine extends MemoryItem {
  /** Kept in a chat that read something private, or about a private project: whoever gets it has read something private. */
  readonly private: boolean;
  /** The vault in whose folder `.drey/memory` it stands, for an entry of a project; whoever kept the text asks for that folder's rules again. */
  readonly vaultId?: string;
}

/** What travels along in every chat: short, and nothing private. */
export interface MemoryStanding {
  /** Lines about the owner, what matters most first. */
  readonly owner: readonly string[];
  /** How many more there are. */
  readonly ownerMore: number;
  /** The project in front; null: there is none, or its folder is closed to models. */
  readonly project: { readonly name: string; readonly titles: readonly string[]; readonly more: number } | null;
  /** How many private lines a search would find for this reader; 0 for one that may not read them. */
  readonly private: number;
}

/** What a chat keeps of a change, to show it and to take it back. */
export interface MemoryChange {
  /** The project it was made in; absent = none was open. */
  readonly project?: string;
  /** The line that is new. */
  readonly kept?: string;
  /** Marks its text, so Undo sees whether it was changed since. */
  readonly seal?: string;
  /** The line that left, or whose place the new one took. */
  readonly left?: string;
}

export interface MemoryDone {
  readonly change: MemoryChange;
  /** Now in the memory; absent when something was only forgotten. */
  readonly line?: MemoryLine;
  readonly old?: MemoryLine;
  /** The very words stood there already, and nothing else changed. */
  readonly already: boolean;
}

export type MemoryReply = ({ readonly ok: true } & MemoryDone) | { readonly ok: false; readonly why: MemoryRefusal | 'no-place'; readonly error: string };

export interface MemoryKeep {
  readonly text: string;
  readonly about: MemoryAbout;
  readonly words: MemoryWords;
  /** The id of the line it replaces. The new one is then about the same as the old one. */
  readonly replaces?: string;
  /** The id of a line it may put right, and that stays: the new one is private when that one is. */
  readonly beside?: string;
  /** The chat read something private: the line keeps that mark. */
  readonly private: boolean;
}

export interface MemoryOlder {
  /** The one line the sentence seems to put right; only the owner says whether it does. */
  readonly replaced: MemoryLine | null;
  /** Others about the same. */
  readonly near: readonly MemoryLine[];
}

export interface PluginMemory {
  /** Null: there is no place for a memory on this device yet. */
  standing(reader: MemoryReader): Promise<MemoryStanding | null>;
  /** Words in any order, or an id. Nothing asked for: everything. */
  search(query: string, reader: MemoryReader): Promise<readonly MemoryLine[]>;
  /** The line `sentence` puts right, found by the program; `named`: an id or some words of it, '' = none. */
  older(sentence: string, named: string, reader: MemoryReader): Promise<MemoryOlder>;
  keep(line: MemoryKeep, reader: MemoryReader): Promise<MemoryReply>;
  forget(id: string, reader: MemoryReader): Promise<MemoryReply>;
  /** Takes a change back: the old line stands again, the new one is gone. `gone`, and nothing is done, when one of them was changed since. */
  undo(change: MemoryChange, reader: MemoryReader): Promise<MemoryReply>;
}
