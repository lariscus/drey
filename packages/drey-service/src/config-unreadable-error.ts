/**
 * D-351 (owner, 2026-12-22: missing or unreadable means locked): the service's `config.json` exists but cannot be
 * read. It is never taken for an empty config: every read and every write of the store rejects with this error, so
 * the access lists in it are not read as none and no write replaces the token and the paired devices it holds.
 * `copy` is the byte copy kept beside it (`config.json.unreadable-<hash>`), null when the bytes could not be read.
 */
export class ConfigUnreadableError extends Error {
  static readonly NAME = 'ConfigUnreadableError';

  constructor(
    readonly file: string,
    readonly reason: string,
    readonly copy: string | null,
  ) {
    super(
      `the settings file ${file} cannot be read (${reason}); Drey Service refuses to start and nothing writes that file until it is repaired or moved away` +
        (copy === null ? '' : `. A copy is kept at ${copy}`),
    );
    this.name = ConfigUnreadableError.NAME;
  }

  /** By name, so a copy of the class bundled elsewhere (Drey's main) is recognised too. */
  static is(error: unknown): error is ConfigUnreadableError {
    return error instanceof Error && error.name === ConfigUnreadableError.NAME;
  }
}
