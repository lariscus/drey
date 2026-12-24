/**
 * The one way the companion core reaches the disk (ADR-0118): the host hands in a text reader and an
 * atomic writer for the paths it names. The core never imports `node:fs`.
 */
export interface CompanionFiles {
  /** The file's text, or null when it does not exist. */
  read(path: string): Promise<string | null>;
  /** Writes the whole file atomically (the host's guarded write). */
  write(path: string, text: string): Promise<void>;
}
