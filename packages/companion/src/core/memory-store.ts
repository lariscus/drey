/**
 * The memory store, one of the four core parts (ADR-0118). What Pia remembers, behind one
 * small interface: her memory layers, the standing memory card (§6.1: at most one open card, lines added to
 * it, nothing reaches `memory.md` before the owner confirms), the journal facts with their sources (§6.2)
 * and the stamp of her last turn the catch-up reads from (§12).
 */

/** A layer the store reads into a turn: `memory.md` and, from req-542 on, `focus.md` (null when absent). */
export type MemoryLayer = 'memory' | 'focus';

/**
 * What the companion's state keeps of a `memory.md` line (req-542): its source, the date it was
 * kept (or last kept again) and its last use. `memory.md` keeps the persona memory's line form; the line is
 * named by its lesson's key.
 */
export interface LineUse {
  readonly key: string;
  /** Where it came from, as the card showed it; null = unknown (a line written before req-542, or by the owner). */
  readonly source: string | null;
  /** `YYYY-MM-DD` it was kept, or kept again on *keep or drop?*. */
  readonly since: string;
  /** `YYYY-MM-DD` of the last turn that used it; null = none yet. */
  readonly lastUse: string | null;
}

/** A line of `memory.md` unused for long: back on the standing card as *keep or drop?*. */
export interface AgeingLine {
  readonly key: string;
  readonly lesson: string;
  readonly source: string | null;
  readonly since: string;
  readonly lastUse: string | null;
  /** Days since its date or its last use, whichever is newer. */
  readonly unusedDays: number;
}

/** A line Pia proposes for her memory. */
export interface ProposedLine {
  /** The lesson, one line, at most 300 characters. */
  readonly text: string;
  /** Where it came from, as the owner reads it on the card (a conversation, a ticket, a note). */
  readonly source: string;
  /** The ticket it concerns, written into `memory.md`'s evidence; null = none. */
  readonly ticket: string | null;
  /** The model that proposed it, written into `memory.md`'s author (`pia/<model>`). */
  readonly model: string;
}

/** A line standing on the card. Ids are `l-<n>`, never reused. */
export interface CardLine extends ProposedLine {
  readonly id: string;
  /** ISO stamp of the proposal. */
  readonly at: string;
}

/** The one standing memory card. `day` is the conversation day it stands in (`YYYY-MM-DD`). */
export interface MemoryCard {
  readonly day: string;
  readonly lines: readonly CardLine[];
}

/** What a confirm did: the lines written to `memory.md`, and the card left (null = closed). */
export interface ConfirmOutcome {
  readonly written: readonly CardLine[];
  readonly card: MemoryCard | null;
}

/** Where a fact comes from: a label the reader sees and the target the link opens. */
export interface FactSource {
  readonly label: string;
  readonly target: string;
}

/**
 * One journal fact (§6.2): one plain sentence from an engine fact or the owner's words, never from text
 * she read, with its source. `key` names the record it came from, so it is written once.
 */
export interface JournalFact {
  readonly key: string;
  /** The daily note's day it belongs to (`YYYY-MM-DD`). */
  readonly day: string;
  /** ISO stamp of the record. */
  readonly at: string;
  readonly sentence: string;
  readonly source: FactSource;
  /** False until the host has put it into the daily note (the note may not exist, or the owner's buffer may be dirty). */
  readonly written: boolean;
}

export interface MemoryStore {
  read(layer: MemoryLayer): Promise<string | null>;
  /** req-542: replaces `focus.md` (the owner's Focus card on Pia's page; later a confirmed proposal). */
  writeFocus(text: string): Promise<void>;
  /** Adds the line to the open card, or opens the card on `day` when none is open. */
  propose(line: ProposedLine, day: string): Promise<MemoryCard>;
  /** Writes exactly these lines to `memory.md` and takes them off the card; unknown ids are ignored. */
  confirm(ids: readonly string[]): Promise<ConfirmOutcome>;
  /** Drops these lines from the card; nothing is written. */
  reject(ids: readonly string[]): Promise<MemoryCard | null>;
  /** The open card, or null. */
  card(): Promise<MemoryCard | null>;
  /** Moves the open card into `day`'s conversation (midnight); the lines stay as they are. */
  carryTo(day: string): Promise<MemoryCard | null>;
  /** The facts of records after `since` (all when null), oldest first. */
  journalFacts(since: string | null): Promise<readonly JournalFact[]>;
  /** Records the lines a turn used (the owner's message and her reply speak of them) on `day`; answers their keys. */
  noteUse(texts: readonly string[], day: string): Promise<readonly string[]>;
  /** The lines unused for more than `days` days before `day`: the card's *keep or drop?*. */
  ageing(day: string, days?: number): Promise<readonly AgeingLine[]>;
  /** Keeps ageing lines: their date resets to `day`; `memory.md` is not touched. */
  keepAged(keys: readonly string[], day: string): Promise<void>;
  /** Drops ageing lines: their rows leave `memory.md`; every other line stays as it was. */
  dropAged(keys: readonly string[]): Promise<void>;
}
