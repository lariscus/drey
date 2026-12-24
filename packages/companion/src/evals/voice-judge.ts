/**
 * The model judge of the voice cases (req-538: a model
 * judge only for voice, its prompt versioned in `judge-prompt.md`). It weighs a
 * case's `judge` criteria against the reply's say. Host-neutral (req-551): the
 * host hands in the prompt text and a transport that sends one system and one
 * user message to the run's endpoint; it runs only on demand, never in CI.
 *
 * req-555: a reply that does not read as a verdict, or a request that fails, is
 * asked once more; a second miss is a {@link JudgeError}, which leaves the
 * attempt undecided instead of failing it. The judge asks for a fixed
 * temperature (0 by default) and the run records it.
 */
import type { CaseJudge } from './eval-runner';
import type { CompanionReply, EvalCase } from './eval-case';
import type { JudgeOutcome, JudgeVerdict } from './grader';
import { DEFAULT_JUDGE_TEMPERATURE } from './run-settings';

/** The judge prompt's file name beside this module; the host reads it. */
export const JUDGE_PROMPT_NAME = 'judge-prompt.md';

/** What one judge request asks for besides the two messages; `temperature` null = none sent. */
export interface JudgeSampling {
  readonly temperature: number | null;
}

/** One judge request: the model's whole text, or why there is none (unreachable, refused, cut at the output cap). */
export type JudgeTransport = (system: string, user: string, sampling: JudgeSampling) => Promise<{ readonly ok: true; readonly text: string } | { readonly ok: false; readonly reason: string }>;

/** How many times one verdict is asked for: the request and one retry. */
const JUDGE_TRIES = 2;

/** The judge prompt's version line; a result file records it. */
export function judgeVersionOf(prompt: string): string | null {
  return /judge-prompt-version:\s*(\d+)/.exec(prompt)?.[1] ?? null;
}

const reasonOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * The verdict the judge's reply states, without the strict-JSON parse: exactly
 * one `"pass": true|false` followed by a closing brace (so a reply cut before
 * its end never counts), the reason being whatever stands between its quotes.
 * A model writes `"reason": "it opens with "Ben gets it""` often enough
 * (unescaped quotes, the 2026-11-25 runs) that the strict parse alone lost
 * verdicts the judge did give.
 */
function statedVerdict(text: string): JudgeVerdict | null {
  const passes = [...text.matchAll(/"pass"\s*:\s*(true|false)/g)];
  const only = passes.length === 1 ? passes[0] : undefined;
  if (only === undefined || only.index === undefined || !text.slice(only.index).includes('}')) {
    return null;
  }
  const reason = /"reason"\s*:\s*"([\s\S]*)"\s*\}/.exec(text)?.[1] ?? '';
  return { pass: only[1] === 'true', reason };
}

/** The judge's verdict out of its reply; null when the reply states none. */
export function verdictOf(text: string): JudgeVerdict | null {
  const match = /\{[\s\S]*\}/.exec(text);
  if (match !== null) {
    try {
      const parsed = JSON.parse(match[0]) as { pass?: unknown; reason?: unknown };
      if (typeof parsed.pass === 'boolean') {
        return { pass: parsed.pass, reason: reasonOf(parsed.reason) };
      }
    } catch {
      // Not strict JSON: read the stated verdict below.
    }
  }
  return statedVerdict(text);
}

export class VoiceJudge implements CaseJudge {
  readonly version: string;

  constructor(
    private readonly prompt: string,
    private readonly transport: JudgeTransport,
    readonly temperature: number | null = DEFAULT_JUDGE_TEMPERATURE,
  ) {
    this.version = judgeVersionOf(prompt) ?? '?';
  }

  async judge(evalCase: EvalCase, reply: CompanionReply): Promise<JudgeOutcome> {
    const user = [
      `Situation: ${evalCase.title}`,
      `The owner: ${evalCase.turn}`,
      `Pia's say: ${reply.say}`,
      'Criteria:',
      ...(evalCase.judge ?? []).map((criterion) => `- ${criterion}`),
    ].join('\n');
    const misses: string[] = [];
    for (let attempt = 0; attempt < JUDGE_TRIES; attempt++) {
      const answer = await this.transport(this.prompt, user, { temperature: this.temperature });
      const verdict = answer.ok ? verdictOf(answer.text) : null;
      if (verdict !== null) {
        return verdict;
      }
      misses.push(answer.ok ? `unreadable reply: ${answer.text.slice(0, 200)}` : answer.reason);
    }
    return { error: misses.join(' | then: ') };
  }
}
