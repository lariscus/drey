import type { ChangedPage } from './changed-page';
import type { CodeSpot } from './code-facts';
import type { Finding } from './findings';
import type { PlannedAsk, PlannedChange, PlannedComponent, PlannedDecision, PlannedEdge, PlannedItem } from './planned-change';

/**
 * What the code says to a line: it `agrees`, as everything the line needs was looked up and fits, it `contradicts`, a name
 * was `not_found` among what was read, or the line was `unchecked` because the reading does not hold what it would take.
 */
export type Standing = 'agrees' | 'contradicts' | 'not_found' | 'unchecked';

export type Checked<T> = T & { readonly standing: Standing };

/** A file that uses something that changes and that the plan does not speak of. */
export interface Affected {
  readonly file: string;
  /** What the file exports; empty for one that only starts or passes on. */
  readonly names: readonly string[];
  /** The component it uses. Whether it uses the member that changes is not known. */
  readonly uses: string;
  /** Several can be the one it calls, and what changes is among them. */
  readonly may?: true;
}

/** A call nobody could place, of something with the name of a member that changes: it can mean that one. */
export interface UnsureCall extends CodeSpot {
  readonly member: string;
}

/** A planned change after it was compared with the code and the pages. */
export interface CheckedChange {
  readonly change: PlannedChange;
  /** SDK 1.235. */
  readonly asks?: readonly Checked<PlannedAsk>[];
  readonly newComponents: readonly Checked<PlannedComponent>[];
  readonly newMembers: readonly Checked<PlannedItem>[];
  readonly edges: readonly Checked<PlannedEdge>[];
  readonly changed: readonly Checked<PlannedItem>[];
  readonly gone: readonly Checked<PlannedItem>[];
  readonly decisions: readonly (Checked<PlannedDecision> & { readonly path: string | null })[];
  readonly affected: readonly Affected[];
  /** Targets whose users are not known. While one stands here, `affected` is not all there is. */
  readonly usersUnknown: readonly string[];
  /** Calls that can mean what changes. While one stands here, `affected` is not all there is. */
  readonly unsure?: readonly UnsureCall[];
  /** Each page of the change that could be compared, with its new text woven in. */
  readonly pages: readonly ChangedPage[];
  /** The pages that could not be: the findings say why. */
  readonly pagesNotCompared: readonly string[];
  /** Why the code was not read; null when it was. */
  readonly codeUnread: string | null;
  /** What the reading of the code left out. */
  readonly leftOut: readonly string[];
  /** Those of the text and those of the comparison, by line. */
  readonly findings: readonly Finding[];
}
