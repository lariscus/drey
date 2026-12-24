import type { WorkspaceCloneState } from '../../shared/ipc/workspace';
import type { GitOutcome, GitRun, WorkspaceGit } from './workspace-git';

/** One clone in flight or failed, by workspace and source name. */
interface CloneEntry {
  readonly state: WorkspaceCloneState;
  readonly run: GitRun | null;
}

/** What a finished clone reports back. */
export interface CloneDone {
  readonly workspaceId: string;
  readonly name: string;
  readonly destination: string;
  readonly outcome: GitOutcome;
}

/**
 * The clones of workspace repositories (req-508b): one per source at a time, its percentage,
 * a failure kept on the source until retried or removed, cancel by request. Lives in the main
 * process, so a window reload (a switch) does not stop it. `onChange` fires on each new
 * percentage step and on every end; `onDone` once per finished clone.
 */
export class WorkspaceClones {
  private readonly entries = new Map<string, CloneEntry>();

  constructor(
    private readonly git: WorkspaceGit,
    private readonly onChange: () => void,
    private readonly onDone: (done: CloneDone) => void,
  ) {}

  stateOf(workspaceId: string, name: string): WorkspaceCloneState | undefined {
    return this.entries.get(keyOf(workspaceId, name))?.state;
  }

  isCloning(workspaceId: string, name: string): boolean {
    return this.stateOf(workspaceId, name)?.state === 'cloning';
  }

  async start(workspaceId: string, name: string, url: string, destination: string, branch?: string): Promise<void> {
    const key = keyOf(workspaceId, name);
    if (this.isCloning(workspaceId, name)) {
      return;
    }
    this.entries.set(key, { state: { state: 'cloning', percent: 0 }, run: null });
    this.onChange();
    const run = await this.git.clone(
      url,
      destination,
      (percent) => {
        const current = this.entries.get(key);
        if (current?.state.state === 'cloning' && percent > current.state.percent) {
          this.entries.set(key, { state: { state: 'cloning', percent }, run: current.run });
          this.onChange();
        }
      },
      branch,
    );
    const current = this.entries.get(key);
    this.entries.set(key, { state: current?.state ?? { state: 'cloning', percent: 0 }, run });
    const outcome = await run.done;
    if (outcome.ok) {
      this.entries.delete(key);
    } else {
      this.entries.set(key, { state: { state: 'failed', percent: 0, error: outcome.detail }, run: null });
    }
    this.onChange();
    this.onDone({ workspaceId, name, destination, outcome });
  }

  cancel(workspaceId: string, name: string): void {
    this.entries.get(keyOf(workspaceId, name))?.run?.cancel();
  }

  /** Forgets a failure (the source is retried or removed). */
  clear(workspaceId: string, name: string): void {
    if (!this.isCloning(workspaceId, name)) {
      this.entries.delete(keyOf(workspaceId, name));
    }
  }
}

function keyOf(workspaceId: string, name: string): string {
  return `${workspaceId}\u0000${name}`;
}
