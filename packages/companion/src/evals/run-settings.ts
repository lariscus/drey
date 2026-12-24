/**
 * How a live eval run samples (req-555): how many times each case runs, and
 * the temperature the judge is asked for. Read from the environment beside the
 * endpoint (`README.md`); the CI specs run each case once and never ask a judge.
 */

type Env = Readonly<Record<string, string | undefined>>;

/** Three attempts per case: the smallest number with a strict majority that one odd reply cannot flip. */
export const DEFAULT_REPEATS = 3;
export const MAX_REPEATS = 15;

/** The judge is asked for temperature 0, so the same reply gets the same verdict where the provider honours it. */
export const DEFAULT_JUDGE_TEMPERATURE = 0;

/** `DREY_EVAL_REPEATS`: a whole number from 1 to {@link MAX_REPEATS}; absent or invalid = {@link DEFAULT_REPEATS}. */
export function repeatsFromEnv(env: Env): number {
  const value = Number(env['DREY_EVAL_REPEATS']?.trim() ?? '');
  return Number.isInteger(value) && value >= 1 && value <= MAX_REPEATS ? value : DEFAULT_REPEATS;
}

/**
 * `DREY_EVAL_JUDGE_TEMPERATURE`: a number from 0 to 2, or `off` to send none (a provider
 * that refuses the parameter); absent or invalid = {@link DEFAULT_JUDGE_TEMPERATURE}.
 */
export function judgeTemperatureFromEnv(env: Env): number | null {
  const raw = env['DREY_EVAL_JUDGE_TEMPERATURE']?.trim() ?? '';
  if (raw === 'off') {
    return null;
  }
  const value = raw === '' ? Number.NaN : Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 2 ? value : DEFAULT_JUDGE_TEMPERATURE;
}
