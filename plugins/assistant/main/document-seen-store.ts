/**
 * The document text Pia saw at the end of her last turn, per chat note (req-674, review O-1): the
 * next turn diffs the note against it and carries what the owner changed since. One small JSON file
 * per chat note under the plugin's app-data root, in the chat note's own folder structure per vault
 * (`<root>/document-seen/<vault>/<chats/2026/12/…>.json`) — on this machine, never in the vault, for
 * the reason the turn manifests are kept there (`turn-manifest-store.ts`): a note vault is the
 * owner's, a Git vault or a synced folder, and this is a copy of his text Drey keeps for itself. It goes with the chat
 * (`chat-side-files.ts`).
 *
 * Never throws: a file that cannot be written is a log line (the next turn then carries no diff), a
 * file that is gone or broken reads as nothing seen.
 */
import * as path from 'node:path';

/** What a chat's last turn saw: the attached note's path and its text. */
export interface SeenDocument {
  readonly path: string;
  readonly text: string;
  /** The turns the chat's note held with that turn; fewer now means that the turn was taken back. */
  readonly turns?: number;
}

/** The file system as the store needs it; the specs hand an in-memory one. */
export interface SeenFiles {
  readFile(file: string): Promise<string>;
  writeFile(file: string, text: string): Promise<void>;
  mkdir(dir: string): Promise<void>;
}

export interface DocumentSeenStoreDeps {
  /** The folder the files live under (`<userRoot>/assistant/document-seen`). */
  readonly root: string;
  readonly files: SeenFiles;
  readonly log: (message: string, level?: 'info' | 'warn') => void;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class DocumentSeenStore {
  constructor(private readonly deps: DocumentSeenStoreDeps) {}

  get root(): string {
    return this.deps.root;
  }

  /** The file of a chat note: its own path with `.md` replaced by `.json`, under its vault's folder. */
  fileOf(vaultId: string, chatPath: string): string {
    const name = `${chatPath.replace(/\.md$/i, '')}.json`;
    return path.join(this.deps.root, encodeURIComponent(vaultId), ...name.split('/'));
  }

  /** What the chat's last turn saw; null when nothing is kept or the file does not parse. */
  async read(vaultId: string, chatPath: string): Promise<SeenDocument | null> {
    try {
      const parsed: unknown = JSON.parse(await this.deps.files.readFile(this.fileOf(vaultId, chatPath)));
      if (typeof parsed !== 'object' || parsed === null) {
        return null;
      }
      const { path: notePath, text, turns } = parsed as { path?: unknown; text?: unknown; turns?: unknown };
      return typeof notePath === 'string' && typeof text === 'string' ? { path: notePath, text, ...(typeof turns === 'number' ? { turns } : {}) } : null;
    } catch {
      return null;
    }
  }

  /** Keeps what this turn saw; a failure is logged, never thrown. */
  async write(vaultId: string, chatPath: string, seen: SeenDocument): Promise<void> {
    const file = this.fileOf(vaultId, chatPath);
    try {
      await this.deps.files.mkdir(path.dirname(file));
      await this.deps.files.writeFile(file, JSON.stringify(seen));
    } catch (error) {
      this.deps.log(`seen document for ${chatPath} not written: ${messageOf(error)}`, 'warn');
    }
  }
}
