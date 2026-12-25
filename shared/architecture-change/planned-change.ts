import type { Finding } from './findings';

/** A planned change as its text says it (`specs/architecture-change.md`), before anything is looked up in code or pages. */
export interface PlannedChange {
  /** The first `# ` heading above the chapter; empty without one. */
  readonly title: string;
  /** Null when the chapter gives none. */
  readonly verdict: 'fits' | 'changes' | null;
  readonly why: string;
  /** What of the owner's picture of the project becomes wrong or is missing: the reason to ask him. */
  readonly asks: readonly PlannedAsk[];
  readonly newComponents: readonly PlannedComponent[];
  /** New members of components, channels and commands. */
  readonly newMembers: readonly PlannedItem[];
  readonly edges: readonly PlannedEdge[];
  readonly changed: readonly PlannedItem[];
  readonly gone: readonly PlannedItem[];
  readonly decisions: readonly PlannedDecision[];
  readonly pages: readonly PageStep[];
  /** Where the text does not keep the form. With a refused one the change must not be used. */
  readonly findings: readonly Finding[];
}

/** What kind of change it is that asks: an interface, what a component does for others, a component, a large block. */
export const ASKING = ['interface', 'behaviour', 'component', 'block'] as const;

export interface PlannedAsk {
  readonly about: (typeof ASKING)[number];
  /** `false`: the sentence stands on `page` and is not true afterwards. `missing`: it stands nowhere yet and is true then. */
  readonly says: 'false' | 'missing';
  readonly sentence: string;
  /** Empty for a missing one. */
  readonly page: string;
  readonly line: number;
}

/** What a line is about, and what is said of it. `line` counts from 1 in the text the change was read from. */
export interface PlannedItem {
  /** `Component`, `Component.member`, or the id of a channel or a command such as `note:save`. */
  readonly target: string;
  /** The file or folder that is meant, where the name alone could mean several; else empty. */
  readonly file: string;
  readonly text: string;
  readonly line: number;
}

export interface PlannedComponent {
  readonly name: string;
  readonly folder: string;
  readonly decides: string;
  readonly doesNotDecide: string;
  readonly line: number;
}

export interface PlannedEdge {
  readonly from: string;
  /** The file or folder of `from`, where the name alone could mean several. SDK 1.237. */
  readonly fromFile?: string;
  readonly to: string;
  /** The same of `to`. SDK 1.237. */
  readonly toFile?: string;
  /** The member of `to` that is used; empty when the plan names none. */
  readonly member: string;
  readonly line: number;
}

export interface PlannedDecision {
  /** `ADR-0060`; empty for one that is still to be written. */
  readonly id: string;
  readonly stance: 'fits' | 'replaced' | 'new';
  readonly text: string;
  readonly line: number;
}

/**
 * What happens to a place of a page:
 * - `section`: the section `heading`, all below it included, reads as `text`;
 * - `intro`: only what stands between `heading` and the next heading does, the heading line included;
 * - `after`, `before`: a new section stands next to the section `heading`;
 * - `gone`: the section `heading` goes;
 * - `new_page`, `gone_page`: the whole page comes or goes, and `heading` is empty.
 */
export type PagePlace = 'section' | 'intro' | 'after' | 'before' | 'gone' | 'new_page' | 'gone_page';

export interface PageStep {
  /** Path from the top of the project, with `/`. */
  readonly page: string;
  readonly place: PagePlace;
  /** As the page has it now: `## Heading`, or `## Above > ### Heading` where the name alone is not enough. */
  readonly heading: string;
  /** Lines end with LF, no empty line at either end; empty for what goes. */
  readonly text: string;
  readonly line: number;
}

export const isIn = (file: string, place: string): boolean => file === place || file.startsWith(`${place}/`);
/** The status of a decision that does not count any more. */
export const hasEnded = (status: string): boolean => /^(?:superseded|deprecated|rejected|withdrawn|replaced)\b/i.test(status);

/** The component of `Component.member`, or the name itself. */
export const ownerOf = (target: string): string => target.split('.')[0] ?? target;
export const memberOf = (target: string): string | null => target.split('.')[1] ?? null;
/** An id that cannot be a component or a member of one. */
export const isId = (target: string): boolean => !/^[\p{L}_$][\p{L}\p{N}_$]*(?:\.[\p{L}_$][\p{L}\p{N}_$]*)?$/u.test(target);

/** The id of a channel or a command. One such as `terminal.open` looks like a member, but nobody exports a `terminal`. */
export const isUnknownId = (target: string, isName: (owner: string) => boolean): boolean =>
  isId(target) || (memberOf(target) !== null && /^\p{Ll}/u.test(target) && !isName(ownerOf(target)));

/** Components the plan takes from one folder and puts in another: they stand among what goes and what comes. */
export function movedIn({ gone, newComponents }: PlannedChange): ReadonlySet<string> {
  return new Set(newComponents.map(({ name }) => name).filter((name) => gone.some(({ target }) => target === name)));
}
