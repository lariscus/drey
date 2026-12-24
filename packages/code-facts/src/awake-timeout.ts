/** How long one step of the wait is: a sleep inside it is not counted. */
const STEP_MS = 15_000;

/**
 * Runs `fn` after `ms` of a machine that is awake; returns the cancel. A plain timer fires the moment the machine
 * wakes, so a reading that began a minute before the lid closed would be ended for taking too long.
 */
export function awakeTimeout(ms: number, fn: () => void, stepMs = STEP_MS): () => void {
  let left = ms;
  let timer: ReturnType<typeof setTimeout>;
  const next = (): void => {
    const step = Math.min(stepMs, left);
    timer = setTimeout(() => {
      left -= step; // however long the step really took
      return left > 0 ? next() : fn();
    }, step);
  };
  next();
  return () => clearTimeout(timer);
}
