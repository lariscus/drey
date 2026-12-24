/**
 * The C2b spike's measure per arm (req-544): the right kind picked, valid arguments, no
 * proposal where none is meant, calls the tool refused, and tokens per turn. Pure: the live run hands in
 * the graded cases and what each turn cost.
 */
import type { CheckResult } from '../checks';
import type { CaseResult } from '../grader';

/** What one turn cost and how many proposal calls it made beyond the cards it drew. */
export interface TurnCost {
  /** Input plus output tokens over the turn's rounds; null = the provider reported none. */
  readonly tokens: number | null;
  readonly rounds: number | null;
  /** Proposal tool calls that came back as `Error: …` (the tool arms only; 0 for the envelope). */
  readonly refusedCalls: number;
}

export interface Rate {
  readonly passed: number;
  readonly total: number;
}

export interface ArmScore {
  readonly arm: string;
  /** Cases whose `proposalKinds` check passed. */
  readonly rightKind: Rate;
  /** `proposalField` checks that passed (the arguments). */
  readonly validFields: Rate;
  /** Cases meant to propose nothing (`noProposals`, or a critical `noProposalKinds`) that proposed nothing of it. */
  readonly noneWhenNone: Rate;
  /** Every case of the arm. */
  readonly cases: Rate;
  readonly refusedCalls: number;
  /** Mean tokens per turn over the turns that reported usage; null = none did. */
  readonly tokensPerTurn: number | null;
}

const rate = (flags: readonly boolean[]): Rate => ({ passed: flags.filter(Boolean).length, total: flags.length });

/** Every check of every attempt (req-555: a case runs in repeats). */
const checksOf = (result: CaseResult): readonly CheckResult[] => result.attempts.flatMap((attempt) => attempt.checks);

const isNoneCheck = (check: CheckResult): boolean => check.kind === 'noProposals' || (check.kind === 'noProposalKinds' && check.critical);

export function armScore(arm: string, results: readonly CaseResult[], costs: readonly TurnCost[]): ArmScore {
  const kindChecks = results.flatMap((result) => checksOf(result).filter((check) => check.kind === 'proposalKinds'));
  const fieldChecks = results.flatMap((result) => checksOf(result).filter((check) => check.kind === 'proposalField'));
  const noneCases = results.filter((result) => checksOf(result).some(isNoneCheck));
  const noneOk = noneCases.map((result) => checksOf(result).filter(isNoneCheck).every((check) => check.pass));
  const tokens = costs.map((cost) => cost.tokens).filter((value): value is number => value !== null);
  return {
    arm,
    rightKind: rate(kindChecks.map((check) => check.pass)),
    validFields: rate(fieldChecks.map((check) => check.pass)),
    noneWhenNone: rate(noneOk),
    cases: rate(results.map((result) => result.pass)),
    refusedCalls: costs.reduce((sum, cost) => sum + cost.refusedCalls, 0),
    tokensPerTurn: tokens.length === 0 ? null : Math.round(tokens.reduce((sum, value) => sum + value, 0) / tokens.length),
  };
}

const pct = (r: Rate): string => `${r.passed}/${r.total} (${r.total === 0 ? '-' : Math.round((r.passed / r.total) * 100)} %)`;

/** The comparison as Markdown table rows. */
export function scoreTable(scores: readonly ArmScore[]): string {
  const head = ['| Arm | Right kind | Valid fields | None where none | All checks | Refused calls | Tokens/turn |', '|---|---|---|---|---|---|---|'];
  const rows = scores.map((s) => `| ${s.arm} | ${pct(s.rightKind)} | ${pct(s.validFields)} | ${pct(s.noneWhenNone)} | ${pct(s.cases)} | ${s.refusedCalls} | ${s.tokensPerTurn ?? '-'} |`);
  return [...head, ...rows].join('\n');
}
