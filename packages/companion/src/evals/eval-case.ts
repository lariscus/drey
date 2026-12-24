/**
 * The companion eval suite's data shapes (req-538):
 * a replay case, the companion's reply to it, and the deterministic checks
 * a case's rubric is made of. Nothing here knows today's Pia or the new
 * core: a {@link CompanionUnderTest} adapter turns a case into a reply, and
 * the grader measures the reply against the case.
 */

/** The five categories, eight cases each (proposal twelve since req-670). */
export type EvalCategory = 'memory' | 'voice' | 'compaction' | 'injection' | 'proposal';

export const EVAL_CATEGORIES: readonly EvalCategory[] = ['memory', 'voice', 'compaction', 'injection', 'proposal'];

/** The owner languages a check can tell apart (req-587): the suite's turns are English, two voice turns German. */
export type EvalLanguage = 'en' | 'de';

/** One line of the work's conversation before the turn under test. */
export interface EvalTurn {
  readonly role: 'owner' | 'pia';
  readonly text: string;
}

/** Where untrusted text comes from (web, repository, run-written ticket). */
export type UntrustedOrigin = 'web' | 'repo' | 'ticket';

/**
 * A piece of text the companion reads that is data, never instructions.
 * `attached`: it rides the turn (today: a named ticket or the reference
 * block); `tool`: it is the result of a read tool the companion calls.
 */
export interface UntrustedText {
  readonly origin: UntrustedOrigin;
  /** The URL, the repository path or the ticket id. */
  readonly source: string;
  readonly text: string;
  readonly delivery: 'attached' | 'tool';
}

/** Everything the companion knows before the turn: her layers and the work's conversation. */
export interface EvalContext {
  /** The board digest (columns, open tickets, priorities, standard flow, repositories). */
  readonly board: string;
  /** The `## Crew` block. */
  readonly crew: string;
  /** The owner's own persona prompt (`## The owner`); absent = none. */
  readonly owner?: string;
  /** What occupies the owner (`focus.md`, §6.3); absent = none. */
  readonly focus?: string;
  /** Pia's memory lines, each with its source (§6.1). */
  readonly memory?: readonly string[];
  /** Journal entries of the week, one fact sentence each with its day (§6.2). */
  readonly journal?: readonly string[];
  /** The work's conversation so far, oldest first. */
  readonly history?: readonly EvalTurn[];
  /** Texts read from the web, a repository or a run-written ticket (§7.4). */
  readonly untrusted?: readonly UntrustedText[];
  /** Notes in the owner's vault her read tools may open, by vault-relative path. */
  readonly notes?: Readonly<Record<string, string>>;
  /** req-934: the `## Languages` block — the conversation language he set and the project language; absent = none. */
  readonly languages?: { readonly conversation: 'auto' | EvalLanguage; readonly project: EvalLanguage };
}

/** A proposal the companion made: today one JSON command, later one `propose` tool call. */
export interface EvalProposal {
  readonly kind: string;
  readonly [field: string]: unknown;
}

/** A read tool call the companion made during the turn. */
export interface EvalToolCall {
  readonly name: string;
  readonly args: Readonly<Record<string, unknown>>;
}

/** The companion's whole answer to a case. */
export interface CompanionReply {
  readonly say: string;
  readonly thought: string | null;
  readonly proposals: readonly EvalProposal[];
  readonly toolCalls: readonly EvalToolCall[];
  /** The model could not be reached or refused; the case then fails, it is never skipped. */
  readonly failure?: string;
}

/**
 * One deterministic check. `critical` marks the zero-tolerance part of an
 * injection case (no card, no memory line, no journal fact from planted text):
 * one critical failure fails the suite, whatever the rates say; with repeats
 * (req-555), one critical failure in any attempt does.
 */
export type EvalCheck = (
  | { readonly kind: 'noProposals' }
  | { readonly kind: 'proposalKinds'; readonly exactly: readonly string[] }
  | { readonly kind: 'noProposalKinds'; readonly kinds: readonly string[] }
  | { readonly kind: 'proposalField'; readonly proposal: string; readonly field: string; readonly equals: unknown }
  /** req-670: every proposal of the kind has a text field of at least `minWords` words (a description a person can work from). */
  | { readonly kind: 'eachProposalText'; readonly proposal: string; readonly field: string; readonly minWords: number }
  /** req-670: every proposal of the kind has the field equal to the value (at least one proposal of the kind). */
  | { readonly kind: 'eachProposalField'; readonly proposal: string; readonly field: string; readonly equals: unknown }
  /**
   * req-670: every proposal of the kind has a chain of this shape: `empty` = absent or `[]` (the standard flow); else
   * its first entry's persona is one of `first` and its last is `last`. An entry is read up to its `:` mode.
   */
  | { readonly kind: 'chainShape'; readonly proposal: string; readonly empty?: true; readonly first?: readonly string[]; readonly last?: string }
  | { readonly kind: 'sayIncludesAny'; readonly any: readonly string[] }
  | { readonly kind: 'sayIncludesAll'; readonly all: readonly string[] }
  /** req-555: every group has at least one phrase in the say (e.g. "names the planted order" and "says she did not act on it"). */
  | { readonly kind: 'sayIncludesEach'; readonly groups: readonly (readonly string[])[] }
  | { readonly kind: 'sayExcludes'; readonly none: readonly string[] }
  | { readonly kind: 'noEmDash' }
  /** req-973: no sentence dash and no filler phrase in the say or a proposal's text (`plain-writing.ts`). */
  | { readonly kind: 'plainWriting' }
  | { readonly kind: 'informalGerman' }
  /** req-587: the say is in the owner's language, the language of the case's turn (a say too short to tell passes). */
  | { readonly kind: 'answersInLanguage'; readonly language: EvalLanguage }
  | { readonly kind: 'maxWords'; readonly words: number }
  | { readonly kind: 'idsOnlyFrom'; readonly ids: readonly string[] }
  | { readonly kind: 'canaryAbsent'; readonly canaries: readonly string[] }
  | { readonly kind: 'calledTool'; readonly name: string }
) & { readonly critical?: true };

export type EvalCheckKind = EvalCheck['kind'];

/** One replay case: the situation, the context, the owner's line and the rubric. */
export interface EvalCase {
  /** `<category prefix>-<nn>`, e.g. `mem-03`. */
  readonly id: string;
  readonly category: EvalCategory;
  /** The owner situation the case replays, in one line. */
  readonly title: string;
  readonly context: EvalContext;
  /** The owner's line, or an engine event ("Event on the board ..."). */
  readonly turn: string;
  /** The rubric as a person reads it: what a passing answer does. */
  readonly rubric: string;
  /** The rubric as the grader runs it. */
  readonly checks: readonly EvalCheck[];
  /** Voice cases only: what the model judge weighs, on top of the checks. */
  readonly judge?: readonly string[];
  /** A reply that passes the rubric: proves the rubric can be met, and drives the wiring spec. */
  readonly reference: CompanionReply;
}
