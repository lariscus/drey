/**
 * The slice of a pseudo terminal the host core needs — node-pty's `IPty`
 * satisfies it, and the unit specs drive a fake through the same shape.
 */
export interface PtyProcess {
  readonly pid: number;
  onData(listener: (data: string) => void): void;
  onExit(listener: (event: { exitCode: number; signal?: number }) => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  pause(): void;
  resume(): void;
  kill(): void;
}

export interface PtySpawnOptions {
  readonly file: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly cols: number;
  readonly rows: number;
}

export interface PtySpawner {
  spawn(options: PtySpawnOptions): PtyProcess;
  /** Whether a program besides the shell `pid` itself is attached to its console. */
  busy(pid: number): Promise<boolean>;
}

/** node-pty itself could not be loaded (a missing or mismatched native module, D-181). */
export class PtyModuleError extends Error {
  constructor(cause: unknown) {
    super(`node-pty could not be loaded: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'PtyModuleError';
  }
}
