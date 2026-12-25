import type { ArchitectureFactId, ChangeLevel } from '../../architecture-levels';

/**
 * - `as_confirmed`: the plan says it and the code has it;
 * - `not_planned`: the code has it and no line of the plan speaks of it;
 * - `missing`: the plan says it and the code does not have it;
 * - `not_proven`: the facts of the code cannot say it, and `seen` says why.
 */
export type BuiltStanding = 'as_confirmed' | 'not_planned' | 'missing' | 'not_proven';

/** A line of the plan by its key, or a fact of the code that no line speaks of. */
export type BuiltKind = 'new' | 'edge' | 'change' | 'gone' | 'decision' | ArchitectureFactId;

export interface BuiltItem {
  readonly kind: BuiltKind;
  /** A line of the plan was confirmed, so it weighs as much as a stop. */
  readonly level: ChangeLevel;
  readonly name: string;
  /** The files, the folder or the region it is about. */
  readonly place: string;
  /** What the plan says of it; empty for what is not planned. */
  readonly planned: string;
  readonly standing: BuiltStanding;
  /** What the code shows, in one sentence; empty when the standing says it all. */
  readonly seen: string;
  /** The line of the plan, from 1; 0 = none. */
  readonly line: number;
}

export interface BuiltChange {
  /** `differs`: something on level stop is not planned, or something is missing. `not_proven`: nothing differs, but not all could be looked at. */
  readonly verdict: 'agrees' | 'differs' | 'not_proven';
  /** The lines of the plan in their order, then what is not planned, stops first. */
  readonly items: readonly BuiltItem[];
  /** What the change touches and nobody read: files, imports and exported names. */
  readonly unread: readonly string[];
}
