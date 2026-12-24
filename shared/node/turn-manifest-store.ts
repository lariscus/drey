/**
 * Where a plugin's own turns keep their manifest (req-581): the Assistant's, and those of the Blender conversation,
 * which has no note and is kept under a fixed name. One JSON line per turn of a chat
 * note, in `<name>.manifest.jsonl` — the engine's convention beside its chat sessions — under the
 * plugin's app-data root, in the chat note's own folder structure per vault:
 * `<root>/turn-manifests/<vault>/<chats/2026/11/…>.manifest.jsonl`. The newest {@link MANIFEST_KEEP}
 * turns are kept.
 *
 * Why not the file beside the note in the vault, as the engine keeps it beside a session: that
 * one is covered by the tickets repository's ensured `.gitignore`. A note vault is the owner's —
 * a Git vault, a synced folder — and Drey writes no `.gitignore` there; a manifest must never be
 * committed or synced (req-540, ADR-0118), and nothing of it belongs in the Files tree. So it
 * stays on this machine, keyed by the chat note it belongs to. A chat note that is moved
 * or renamed in Drey takes its manifests along, and a deleted one's go with it (`chat-side-files.ts`).
 *
 * Never throws: a manifest that cannot be written is a log line, not a failed turn; a file that
 * is gone or broken reads as no manifests.
 */
import * as path from 'node:path';
import { manifestLine, parseManifestLines, type TurnManifest } from '../llm';
import type { SpendReport } from '../plugin-api';

/** The file system as the store needs it; the specs hand an in-memory one. */
export interface ManifestFiles {
  readFile(file: string): Promise<string>;
  writeFile(file: string, text: string): Promise<void>;
  mkdir(dir: string): Promise<void>;
}

export interface TurnManifestStoreDeps {
  /** The folder the manifests live under (`<userRoot>/<plugin>/turn-manifests`). */
  readonly root: string;
  /** The plugin the turns belong to: begins the name a cost is reported under. */
  readonly owner: string;
  readonly files: ManifestFiles;
  readonly log: (message: string, level?: 'info' | 'warn' | 'error') => void;
  /**
   * req-871: a hosted turn's cost, for the month budget of the Assistant's connection's key
   * (`ctx.usage.addSpend` with `key: null`); absent = not reported.
   */
  readonly spend?: (report: SpendReport) => Promise<void>;
}

/** Turns a manifest file keeps; older ones fall off, as the engine's do. */
export const MANIFEST_KEEP = 500;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class TurnManifestStore {
  constructor(private readonly deps: TurnManifestStoreDeps) {}

  get root(): string {
    return this.deps.root;
  }

  /** The manifest file of a chat note: its own path with the `.md` replaced, under its vault's folder. */
  fileOf(vaultId: string, chatPath: string): string {
    const name = `${chatPath.replace(/\.md$/i, '')}.manifest.jsonl`;
    return path.join(this.deps.root, encodeURIComponent(vaultId), ...name.split('/'));
  }

  /** Adds the turn's manifest; a failure is logged, never thrown. */
  async append(vaultId: string, chatPath: string, manifest: TurnManifest): Promise<void> {
    const file = this.fileOf(vaultId, chatPath);
    try {
      const before = await this.deps.files.readFile(file).catch(() => '');
      const kept = [...parseManifestLines(before), manifest].slice(-MANIFEST_KEEP);
      await this.deps.files.mkdir(path.dirname(file));
      await this.deps.files.writeFile(file, kept.map(manifestLine).join(''));
    } catch (error) {
      this.deps.log(`turn manifest for ${chatPath} not written: ${messageOf(error)}`, 'warn');
    }
    if (manifest.costUsd !== null && manifest.costUsd > 0 && manifest.local !== true) {
      await this.deps.spend?.({ key: null, ref: `${this.deps.owner}:${vaultId}:${chatPath}:${manifest.turnAt ?? manifest.at}`, at: manifest.at, costUsd: manifest.costUsd });
    }
  }

  /** The chat note's manifests, oldest first; none when there is no readable file. */
  async read(vaultId: string, chatPath: string): Promise<TurnManifest[]> {
    try {
      return parseManifestLines(await this.deps.files.readFile(this.fileOf(vaultId, chatPath)));
    } catch {
      return [];
    }
  }
}
