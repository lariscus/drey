/**
 * D-274: the vault as the model's vault tools reach it in main (ADR-0071). Every change a tool makes on disk —
 * a write, a delete, a note's review sidecar, a move with the attachments that travel with it — passes here and
 * is refused when it would land outside the vault: the target, or for a path not there yet its nearest existing
 * folder, judged where every link really leads (`landing.ts`). `ToolScope.writeRefusal` says the same to the
 * model before anything is asked; this is the backstop where the file system is.
 *
 * A move runs its own link-keeping rewriter over this guard, never over the bare manager: the whole plan — the
 * target, the note's sidecar, every attachment that travels, every note whose links are rewritten — is judged
 * before anything moves, and each step is judged again as it runs.
 *
 * Only the tool route is guarded: the owner's own saves (`note:save`), renames and deletes go to
 * `VaultManager` directly, so a folder link he set up himself keeps working for him.
 */
import type { RenameLinksRequest, RenameLinksResult, VaultFileEntry, VaultStatus } from '../../shared/ipc-api';
import { reviewSidecarPathFor, type SidecarChange } from '../../shared/review';
import { closedRefusal, type ClosedToTools, type ToolVault } from '../../shared/vault-tools';
import { LinkRewriter, type LinkWriteOptions, type RenameVault, type TravelTest } from '../../shared/link-rewrite/rewriter';
import { assertLandsInside, entryExistsIn, landingRefusal, linkedIn } from './landing';

/** What the guard wraps: the tool port and the rename port with every optional method present (`VaultManager`). */
export type GuardedVault = Required<Omit<ToolVault, 'entryExists' | 'linked' | 'otherEncoding' | 'fileSize' | 'readBytes' | 'replaceBytes' | 'createBytes'>> &
  Pick<ToolVault, 'otherEncoding' | 'fileSize' | 'readBytes'> &
  Required<Omit<RenameVault, 'takeCommentsLeft' | 'ignoreTest'>> &
  Pick<RenameVault, 'ignoreTest'> & {
    listAllVaults?(): VaultStatus[];
    writeBinaryFile?(relativePath: string, bytes: Uint8Array, vaultId: string | undefined, opts: { readonly replaces: Uint8Array }): Promise<number>;
    createBinaryFile?(relativePath: string, bytes: Uint8Array, vaultId: string): Promise<boolean>;
    readFile(relativePath: string, vaultId: string | undefined, options: { readonly singleLink: true }): Promise<{ content: string; modifiedMs: number }>;
  };

const baseName = (rel: string): string => rel.slice(rel.lastIndexOf('/') + 1);

export class LinkGuardedVault implements ToolVault, RenameVault {
  /**
   * The rewriter sees this guard, except that it reads a note as it is: it rewrites the note's links and hands its
   * text to no model, so a note with a second name on disk keeps its links right (D-337).
   */
  private readonly rewriter: LinkRewriter = new LinkRewriter({
    listFiles: (vaultId) => this.listFiles(vaultId),
    readFile: (relativePath, vaultId) => this.vault.readFile(relativePath, vaultId),
    writeFile: (relativePath, content, vaultId, opts) => this.writeFile(relativePath, content, vaultId, opts),
    renameEntry: (fromRel, toRel, fromVaultId, toVaultId) => this.renameEntry(fromRel, toRel, fromVaultId, toVaultId),
    removeDirIfEmpty: (relativePath, vaultId) => this.removeDirIfEmpty(relativePath, vaultId),
    copyEntry: (srcRel, destDirRel, srcVaultId, destVaultId) => this.copyEntry(srcRel, destDirRel, srcVaultId, destVaultId),
    listMarkdownStats: (vaultId) => this.listMarkdownStats(vaultId),
    ignoreTest: async (folders, move) => (await this.vault.ignoreTest?.(folders, move)) ?? null,
  });

  /** For what a plugin closes: also the vaults of a project left while the request that writes still runs (ADR-0149). */
  private readonly everyVault = {
    listVaults: () => this.vault.listAllVaults?.() ?? this.listVaults(),
    realPath: (rel: string, id: string) => this.realPath(rel, id),
    entryExists: (rel: string, id: string) => this.entryExists(rel, id),
  };

  constructor(
    private readonly vault: GuardedVault,
    private readonly closed?: ClosedToTools,
  ) {}

  listVaults(): VaultStatus[] {
    return this.vault.listVaults();
  }

  getActiveVaultId(): string | null {
    return this.vault.getActiveVaultId();
  }

  listFiles(vaultId?: string): Promise<VaultFileEntry[]> {
    return this.vault.listFiles(vaultId);
  }

  listMarkdownFiles(vaultId?: string): Promise<string[]> {
    return this.vault.listMarkdownFiles(vaultId);
  }

  searchableNotes(vaultId?: string): Promise<{ readonly paths: readonly string[]; readonly unread: readonly string[] }> {
    return this.vault.searchableNotes(vaultId);
  }

  listMarkdownStats(vaultId?: string): Promise<ReadonlyArray<{ path: string; mtimeMs: number; size: number }>> {
    return this.vault.listMarkdownStats(vaultId);
  }

  /** D-337: a file with a second name on disk (a hard link) is never read for a model. */
  readFile(relativePath: string, vaultId?: string): Promise<{ content: string; modifiedMs: number }> {
    return this.vault.readFile(relativePath, vaultId, { singleLink: true });
  }

  async readBytes(relativePath: string, vaultId: string, maxBytes: number): Promise<Uint8Array | null> {
    if (this.vault.readBytes === undefined) {
      throw new Error('this vault gives no bytes');
    }
    return this.vault.readBytes(relativePath, vaultId, maxBytes);
  }

  readReviewSidecar(notePath: string, vaultId?: string): Promise<string | null> {
    return this.vault.readReviewSidecar(notePath, vaultId);
  }

  realPath(relativePath: string, vaultId: string): Promise<string | null> {
    return this.vault.realPath(relativePath, vaultId);
  }

  realPaths(relativePaths: readonly string[], vaultId: string): Promise<readonly (string | null)[]> {
    return this.vault.realPaths(relativePaths, vaultId);
  }

  entryExists(relativePath: string, vaultId: string): Promise<boolean> {
    return entryExistsIn(this.vault, relativePath, vaultId);
  }

  /** ADR-0141 rule 3: a hard link's landing cannot be told — a bound conversation's change to it is asked. */
  linked(relativePath: string, vaultId: string): Promise<boolean> {
    return linkedIn(this.vault, relativePath, vaultId);
  }

  otherEncoding(relativePath: string, vaultId: string): Promise<boolean> {
    return this.vault.otherEncoding?.(relativePath, vaultId) ?? Promise.resolve(false);
  }

  fileSize(relativePath: string, vaultId: string): Promise<number | null> {
    return this.vault.fileSize?.(relativePath, vaultId) ?? Promise.resolve(null);
  }

  async replaceBytes(relativePath: string, vaultId: string, bytes: Uint8Array, replaces: Uint8Array): Promise<void> {
    await this.assertMayWrite(relativePath, vaultId);
    await this.vault.writeBinaryFile!(relativePath, bytes, vaultId, { replaces });
  }

  async createBytes(relativePath: string, vaultId: string, bytes: Uint8Array): Promise<boolean> {
    await this.assertMayWrite(relativePath, vaultId);
    return this.vault.createBinaryFile!(relativePath, bytes, vaultId);
  }

  async writeFile(relativePath: string, content: string, vaultId?: string, opts?: LinkWriteOptions): Promise<number> {
    await this.assertMayWrite(relativePath, vaultId);
    return this.vault.writeFile(relativePath, content, vaultId, opts);
  }

  private async assertMayWrite(relativePath: string, vaultId?: string): Promise<void> {
    await assertLandsInside(this.vault, relativePath, vaultId);
    // A move rewrites links in other notes, one a plugin closes to tools included (SDK 1.222).
    const id = vaultId ?? this.getActiveVaultId();
    const refused = this.closed === undefined || id === null ? null : await closedRefusal(this.everyVault, this.closed, id, relativePath);
    if (refused !== null) {
      throw new Error(refused.replace(/^Error: /, ''));
    }
  }

  async saveAsset(bytes: Uint8Array, ext: string, noteRelPath: string, vaultId?: string): Promise<string> {
    await this.assertMayWrite(`${noteRelPath.slice(0, noteRelPath.lastIndexOf('/') + 1)}attachments/picture.${ext}`, vaultId);
    return this.vault.saveAsset(bytes, ext, noteRelPath, vaultId);
  }

  dropAsset(stored: string, noteRelPath: string, vaultId?: string): Promise<void> {
    return this.vault.dropAsset(stored, noteRelPath, vaultId);
  }

  async deleteEntry(relativePath: string, vaultId?: string): Promise<{ trashed: boolean }> {
    await assertLandsInside(this.vault, relativePath, vaultId);
    return this.vault.deleteEntry(relativePath, vaultId);
  }

  async changeReviewSidecar(notePath: string, change: SidecarChange, vaultId?: string): Promise<void> {
    await assertLandsInside(this.vault, reviewSidecarPathFor(notePath), vaultId);
    return this.vault.changeReviewSidecar(notePath, change, vaultId);
  }

  async renameEntry(fromRel: string, toRel: string, fromVaultId?: string, toVaultId?: string): Promise<string> {
    await assertLandsInside(this.vault, fromRel, fromVaultId);
    await assertLandsInside(this.vault, toRel, toVaultId ?? fromVaultId);
    return this.vault.renameEntry(fromRel, toRel, fromVaultId, toVaultId);
  }

  async copyEntry(srcRel: string, destDirRel: string, srcVaultId?: string, destVaultId?: string): Promise<string> {
    await assertLandsInside(this.vault, srcRel, srcVaultId);
    await assertLandsInside(this.vault, `${destDirRel}/${baseName(srcRel)}`, destVaultId ?? srcVaultId);
    return this.vault.copyEntry(srcRel, destDirRel, srcVaultId, destVaultId);
  }

  async removeDirIfEmpty(relativePath: string, vaultId?: string): Promise<void> {
    await assertLandsInside(this.vault, relativePath, vaultId);
    return this.vault.removeDirIfEmpty(relativePath, vaultId);
  }

  /** The tools' link-keeping rename (ADR-0059): the whole plan judged first, refused before anything moves. */
  async rename(request: RenameLinksRequest, mayTravel: TravelTest): Promise<RenameLinksResult> {
    const preview = await this.rewriter.preview(request, undefined, mayTravel);
    const { fromVaultId: from, toVaultId: to } = request;
    const steps: Array<readonly [string, string]> = [
      [request.fromRel, from],
      [request.toRel, to],
      [reviewSidecarPathFor(request.fromRel), from],
      [reviewSidecarPathFor(request.toRel), to],
      ...preview.assets.flatMap((asset) => [[asset.from, from], [asset.to, to]] as const),
    ];
    for (const [rel, vaultId] of steps) {
      const refused = await landingRefusal(this.vault, rel, vaultId);
      if (refused !== null) {
        throw new Error(refused);
      }
    }
    for (const file of preview.files) {
      if ((await landingRefusal(this.vault, file.newPath, from)) !== null) {
        // Not named: it may be a note the caller may not read.
        throw new Error('a note that links there lies behind a link that leads outside the vault, or where it lies cannot be told; nothing was changed');
      }
    }
    return this.rewriter.apply(request, undefined, mayTravel);
  }
}
