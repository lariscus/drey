import { refuseTaken } from '../../shared/taken-id';
import type { CommandRunner } from '../../shared/plugin-api';

/** The one plugin that may run commands for others: the Terminal, which owns the PTYs (ADR-0137). */
export const COMMAND_RUNNER_PLUGIN = 'terminal';

/**
 * The slot behind `ctx.terminal`. Only the Terminal plugin registers, and only once at a time.
 */
export class CommandRunnerSlot {
  private runner: CommandRunner | null = null;

  constructor(private readonly log: (message: string) => void) {}

  register(pluginId: string, runner: CommandRunner): () => void {
    if (pluginId !== COMMAND_RUNNER_PLUGIN) {
      throw new Error(`plugin "${pluginId}" may not register a command runner; only "${COMMAND_RUNNER_PLUGIN}" may`);
    }
    if (this.runner !== null) {
      return refuseTaken(this.log, 'command runner of', pluginId);
    }
    this.runner = runner;
    return () => {
      if (this.runner === runner) {
        this.runner = null;
      }
    };
  }

  current(): CommandRunner | null {
    return this.runner;
  }
}
