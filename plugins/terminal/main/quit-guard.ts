export interface QuitGuardDeps {
  /** In how many terminals something runs that would end with Drey, and the programs that commands left running after their own end. */
  readonly running: () => Promise<{ readonly count: number; readonly left: readonly string[] }>;
  /** Whether the owner is asked at all. */
  readonly asks: () => Promise<boolean>;
  /** Whether the owner was asked and said yes to this quit; only then what commands left ends with Drey. */
  readonly agreed: (yes: boolean) => void;
  /** Asks the owner; true quits. `count` is how many terminals run a program. */
  readonly ask: (count: number, left: readonly string[]) => Promise<boolean>;
}

/**
 * The terminal's quit guard: closing Drey ends its own PTY host and every shell, so while a program started from a
 * terminal runs the owner is asked once. What commands left running ends only on that answer. Resolves true to let
 * Drey close.
 */
export function createQuitGuard(deps: QuitGuardDeps): () => Promise<boolean> {
  return async () => {
    deps.agreed(false);
    if (!(await deps.asks())) {
      return true;
    }
    const { count, left } = await deps.running();
    if (count === 0 && left.length === 0) {
      return true;
    }
    const yes = await deps.ask(count, left);
    deps.agreed(yes);
    return yes;
  };
}
