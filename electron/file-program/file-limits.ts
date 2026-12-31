/** What a program that reads one file and the one that starts it agree on. */

/** What one reading may take, its start included. The memory counts for the whole program, about 100 MB of it before a file is opened. */
export interface FileLimits {
  readonly ms: number;
  readonly megabytes: number;
}

export const FILE_LIMITS: FileLimits = { ms: 30_000, megabytes: 1024 };

/** The program ended itself, because the file took more memory than {@link FileLimits}. */
export const TOO_HARD = 3;
