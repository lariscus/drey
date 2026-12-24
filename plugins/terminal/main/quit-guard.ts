export interface QuitGuardDeps {
  /** Every live session id. */
  readonly sessions: () => readonly string[];
  /** In how many of them something runs that would end with Drey (`RunningPrograms`). */
  readonly running: (sessions: readonly string[]) => Promise<number>;
  /** The owner's setting; `false` turns the ask off. */
  readonly confirmClose: () => Promise<boolean | undefined>;
  /** The programs that commands left running after their own end (`RunLeftovers`). */
  readonly leftovers: () => Promise<readonly string[]>;
  /** Whether the owner was asked and said yes to this quit; only then what commands left ends with Drey. */
  readonly agreed: (yes: boolean) => void;
  /** Asks the owner; true quits. `count` is how many terminals run a program. */
  readonly ask: (count: number, leftovers: readonly string[]) => Promise<boolean>;
}

/**
 * The terminal's quit guard (req-601c): closing Drey
 * ends the PTY host and every shell, so while a program started from a
 * terminal runs the owner is asked once. What commands left running ends only on that answer. Resolves true to let Drey close.
 */
export function createQuitGuard(deps: QuitGuardDeps): () => Promise<boolean> {
  return async () => {
    deps.agreed(false);
    if ((await deps.confirmClose()) === false) {
      return true;
    }
    const [count, leftovers] = await Promise.all([deps.running(deps.sessions()), deps.leftovers()]);
    if (count === 0 && leftovers.length === 0) {
      return true;
    }
    const yes = await deps.ask(count, leftovers);
    deps.agreed(yes);
    return yes;
  };
}
