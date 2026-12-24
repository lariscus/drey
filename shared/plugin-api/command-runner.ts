/**
 * The command-run seam (SDK 1.177, req-988), main side: the plugin that owns the terminal's PTYs
 * registers one runner (`ctx.terminal.registerCommandRunner`), another plugin's main hands it a command it has
 * checked itself and gets the run's output back. The run is a terminal session like any other — its quit guard,
 * its end with the window that started it — so the renderer of the terminal plugin can take the same run into its
 * panel (`terminal.takeRun`, a command with `{ runId }`); from then on the output goes there and the caller hears
 * `moved`, then `exit`. No timeout; `stop` ends the whole process tree.
 */
export interface CommandRunRequest {
  /** The command line as the owner saw it, run by the shell the runner picks. */
  readonly command: string;
  /** An absolute folder the caller checked. */
  readonly cwd: string;
  /** The `WebContents` id of the window the run belongs to: only that window can take it into its panel. */
  readonly windowId: number;
  /** A name for the run where the terminal shows it (its tab). */
  readonly title: string;
}

export interface CommandRunEvents {
  /** Output while the run is the caller's; after `moved` none comes. */
  data(chunk: string): void;
  /** The terminal panel took the run. */
  moved(): void;
  exit(exitCode: number): void;
  /**
   * After `exit` (SDK 1.219): the programs the command started that still run, by name; again whenever that changes, and
   * an empty list once nothing is left or nobody can tell any more. The browser the user works in and Drey's own service
   * are never among them, and `stop` lets them be. Never called when the command left nothing, or where the runner cannot tell.
   */
  left?(programs: readonly string[]): void;
}

export interface CommandRunHandle {
  /** The run's id, the terminal session's: what `terminal.takeRun` names. */
  readonly runId: string;
  /**
   * Ends the run and every process it started; after `exit`, what it left running (SDK 1.219). Resolves once the system
   * was told to end them all and the terminal is closing: normally at once, after fifteen seconds at most. A process the system refuses to end stays; the log says so.
   */
  stop(): Promise<void>;
}

export interface CommandRunner {
  /** Starts the command; rejects when no shell could start. */
  run(request: CommandRunRequest, events: CommandRunEvents): Promise<CommandRunHandle>;
}
