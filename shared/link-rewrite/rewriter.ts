import type {
  RenameLinksPreview,
  RenameLinksRequest,
  RenameLinksResult,
} from '../ipc-api';
import { movedNotesWith, planRename } from './plan';
import type { LinkPatch, RenamePlan, RenamePlanInput } from './plan';
import { flattenFiles, ignoredFiles, readNote, reusable, spelledAs, stampsOf, unreadFolders, type HeldNote } from './vault-reading';
import { scanLinks, type LinkRef } from '../link-scan';
import { NoteChangedError } from '../note-changed';
import type { CommentsLeftKind } from '../review';
import { RenameCancelledError, UNWATCHED, type RenameVault, type RenameWatch, type TravelTest } from '../rename-vault';
import { NOTE_FILE } from '../wikilinks';

export { RenameCancelledError, type LeftComments, type LinkWriteOptions, type PlannedMove, type RenameVault, type RenameWatch, type TravelTest } from '../rename-vault';

/** What a tool's answer says of comments that are not where their file is. */
export const COMMENTS_LEFT: Readonly<Record<CommentsLeftKind, string>> = {
  stayed: 'the comments could not be moved along and lie in this file',
  copy_left: 'the comments moved along, but a copy of them could not be removed and stays in this file',
  not_copied: 'the comments could not be copied along and lie in this file',
  not_set_aside: 'these comments of an earlier file of this name could not be set aside, so the new file shows them',
  not_removed: 'the comments could not be deleted and lie in this file',
};

/** What it says of a note or folder whose links are not known. */
export const LINKS_UNREAD = 'it could not be read, so links in it were not checked';

/** How often a note that is saved meanwhile is read and planned again. */
const ATTEMPTS = 3;

/** How long a preview's texts wait for their apply (the dialog may stay open). */
const HOLD_MS = 10 * 60 * 1000;

/**
 * Carries a rename / move out WITH its links intact (milestone 59,
 * ADR-0059): reads the vault as it is right now, lets the pure planner
 * (`plan.ts`) decide which notes need rewriting and which
 * attachments travel, renames, then applies the plan.
 *
 * There is no standing index behind this -- every plan is one scan of
 * the source vault's notes. What gets written is computed at apply time, not
 * what a preview showed a moment earlier. The apply re-plans, but reads
 * again only the notes whose stamp changed since its preview (D-161): the
 * preview's texts are held until the apply, the next preview or
 * {@link HOLD_MS}, whichever comes first. A note that is rewritten is read
 * once more right before, and written only over that text.
 *
 * `mayTravel` is the check of a caller that is not the owner: it is asked for
 * every attachment that would go along.
 */
export class LinkRewriter {
  private held: { readonly vaultId: string | undefined; readonly notes: Map<string, HeldNote>; readonly timer: ReturnType<typeof setTimeout> } | null = null;

  constructor(private readonly vaults: RenameVault) {}

  /** What the rename would change. Touches nothing; throws {@link RenameCancelledError} when cancelled. */
  async preview(request: RenameLinksRequest, watch: RenameWatch = UNWATCHED, mayTravel?: TravelTest): Promise<RenameLinksPreview> {
    this.release();
    const { plan, notes, unread } = await this.plan(request, null, watch, mayTravel);
    if (notes.size > 0) {
      const timer = setTimeout(() => this.release(), HOLD_MS);
      (timer as { unref?: () => void }).unref?.();
      this.held = { vaultId: request.fromVaultId, notes, timer };
    }
    return {
      files: plan.patches.map((p) => ({
        path: p.path,
        newPath: p.newPath,
        links: p.links,
        before: p.before,
        after: p.after,
      })),
      assets: plan.assets,
      ...(plan.taken.length > 0 ? { taken: plan.taken } : {}),
      ...(unread.length > 0 ? { unread } : {}),
    };
  }

  /**
   * Renames, then moves the planned attachments and rewrites the planned
   * notes: a link to an attachment that could not go along leads to where it
   * stayed. A cancel is honoured until the rename itself
   * ({@link RenameCancelledError}, nothing touched); from then on the
   * rewrite runs to its end.
   */
  async apply(request: RenameLinksRequest, watch: RenameWatch = UNWATCHED, mayTravel?: TravelTest): Promise<RenameLinksResult> {
    const { fromRel, toRel, fromVaultId, toVaultId } = request;
    const reuse = this.held !== null && this.held.vaultId === fromVaultId ? this.held.notes : null;
    this.release();
    const planned = await this.plan(request, reuse, watch, mayTravel);
    if (watch.cancelled()) {
      throw new RenameCancelledError();
    }
    const path = await this.vaults.renameEntry(fromRel, toRel, fromVaultId, toVaultId);
    const spelled = planned.input.fromRel;
    const result: RenameLinksResult = {
      path,
      ...(spelled === fromRel ? {} : { from: spelled }),
      written: [],
      buffers: [],
      assets: [],
      failed: planned.unread.map((note) => ({ path: note, reason: LINKS_UNREAD })),
    };
    const { assets } = planned.plan;
    const total = (plan: RenamePlan): number => plan.patches.filter((patch) => !planned.buffered.has(patch.path)).length + assets.length;
    let done = 0;
    await this.applyAssets(planned, request, result, () => watch.progress('updating', ++done, total(planned.plan)));
    const plan = result.assets.length === assets.length ? planned.plan : planRename({ ...planned.input, assets: result.assets });
    await this.applyPatches({ ...planned, plan }, fromVaultId, result, () => watch.progress('updating', ++done, total(plan)));
    result.failed.push(...(this.vaults.takeCommentsLeft?.() ?? []).map(({ file, kind }) => ({ path: file, reason: COMMENTS_LEFT[kind] })));
    return result;
  }

  private async applyPatches(planned: PlanResult, vaultId: string, result: RenameLinksResult, step: () => void): Promise<void> {
    for (const patch of planned.plan.patches) {
      if (planned.buffered.has(patch.path)) {
        result.buffers.push({ path: patch.newPath, replacements: patch.replacements });
        continue;
      }
      step();
      try {
        if (await this.rewrite(patch, planned, vaultId)) {
          result.written.push(patch.newPath);
        }
      } catch (error) {
        result.failed.push({ path: patch.newPath, reason: messageOf(error) });
      }
    }
  }

  private async applyAssets(planned: PlanResult, request: RenameLinksRequest, result: RenameLinksResult, step: () => void): Promise<void> {
    const { fromVaultId, toVaultId } = request;
    for (const asset of planned.plan.assets) {
      step();
      try {
        if (asset.kind === 'move') {
          await this.vaults.renameEntry(asset.from, asset.to, fromVaultId, toVaultId);
          await this.vaults.removeDirIfEmpty(dirOf(asset.from), fromVaultId);
        } else {
          await this.vaults.copyEntry(asset.from, dirOf(asset.to), fromVaultId, toVaultId);
        }
        result.assets.push(asset);
      } catch (error) {
        // No link leads from one vault into the other: the note's link to it is dead, so it is named with the file.
        const notes = fromVaultId === toVaultId ? [] : movedNotesWith(planned.input, asset.from);
        const dead = notes.length === 0 ? '' : `; the link to it is dead now in ${notes.join(', ')}`;
        result.failed.push({ path: asset.from, reason: messageOf(error) + dead });
      }
    }
  }

  /**
   * Writes a note's new links over the text it holds now. A save that comes
   * between is never overwritten: the write is refused, the note read and
   * planned again, {@link ATTEMPTS} times. False when a save took the links
   * away and nothing is left to write.
   */
  private async rewrite(patch: LinkPatch, planned: PlanResult, vaultId: string): Promise<boolean> {
    let changed = new NoteChangedError();
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const now = await readNote(this.vaults, patch.newPath, vaultId);
      if (now === null) {
        throw new Error('The note could not be read before its links were rewritten.');
      }
      const after = planned.contents.get(patch.path) === now.content ? patch.after : replan(patch, planned, now.content);
      if (after === null) {
        return false;
      }
      try {
        const base = now.mtimeMs === undefined ? {} : { baseModifiedMs: now.mtimeMs, mustExist: true };
        await this.vaults.writeFile(patch.newPath, now.crlf ? after.replace(/\n/g, '\r\n') : after, vaultId, { origin: 'links', ...base });
        return true;
      } catch (error) {
        if (!(error instanceof NoteChangedError)) {
          throw error;
        }
        changed = error;
      }
    }
    throw changed;
  }

  private release(): void {
    if (this.held !== null) {
      clearTimeout(this.held.timer);
      this.held = null;
    }
  }

  /**
   * Plans over the vault as it is. `reuse` (a preview's notes) stands in
   * for a read wherever the note's stamp is unchanged; `notes` hands back
   * what this plan read, stamped, for an apply to reuse.
   */
  private async plan(
    request: RenameLinksRequest,
    reuse: ReadonlyMap<string, HeldNote> | null,
    watch: RenameWatch,
    mayTravel: TravelTest | undefined,
  ): Promise<PlanResult> {
    const { toRel, fromVaultId, toVaultId } = request;
    const tree = await this.vaults.listFiles(fromVaultId);
    const files = flattenFiles(tree);
    const buffers = new Map(request.buffers.map((b) => [b.path, b.content]));
    const { contents, notes, unread } = await this.readNotes(files, buffers, fromVaultId, reuse, watch);
    const targetTree = fromVaultId === toVaultId ? undefined : await this.vaults.listFiles(toVaultId);
    const closed = unreadFolders(tree);
    unread.push(...closed);
    const scanned = scanNotes(contents, unread);
    const fromRel = spelledAs(tree, request.fromRel);
    const input: RenamePlanInput = {
      files,
      fromRel,
      toRel,
      contents,
      scanned,
      unreadFolders: closed,
      ignored: ignoredFiles(tree),
      ignoredAfter: (await this.vaults.ignoreTest?.(newFolders(files, fromRel, toRel), { fromRel, toRel, fromVaultId, toVaultId })) ?? undefined,
      ...(targetTree === undefined ? {} : { targetFiles: flattenFiles(targetTree), targetIgnored: ignoredFiles(targetTree) }),
    };
    const plan = await settle(input, request, mayTravel);
    return { plan, buffered: new Set(buffers.keys()), notes, unread, contents, input };
  }

  private async readNotes(
    files: readonly string[],
    buffers: ReadonlyMap<string, string>,
    vaultId: string,
    reuse: ReadonlyMap<string, HeldNote> | null,
    watch: RenameWatch,
  ): Promise<Pick<PlanResult, 'contents' | 'notes' | 'unread'>> {
    // Only an apply with a preview to reuse stats the notes: the preview
    // keeps the time each read reported, so it costs no listing of its own.
    const stamps = reuse === null ? null : await stampsOf(this.vaults, vaultId);
    const contents = new Map<string, string>();
    const notes = new Map<string, HeldNote>();
    const unread: string[] = [];
    const noteFiles = files.filter((p) => NOTE_FILE.test(p));
    for (const [index, note] of noteFiles.entries()) {
      if (watch.cancelled()) {
        throw new RenameCancelledError();
      }
      watch.progress('checking', index + 1, noteFiles.length);
      const buffer = buffers.get(note);
      if (buffer !== undefined) {
        contents.set(note, buffer);
        continue;
      }
      const read = reusable(reuse?.get(note), stamps?.get(note)) ?? (await readNote(this.vaults, note, vaultId));
      if (read === null) {
        unread.push(note); // Its links are unknown: it is not rewritten, and the result names it.
        continue;
      }
      contents.set(note, read.content);
      if (read.mtimeMs !== undefined) {
        notes.set(note, read);
      }
    }
    return { contents, notes, unread };
  }
}

/** The folders the moved files will lie in. */
function newFolders(files: readonly string[], fromRel: string, toRel: string): string[] {
  const moved = files.filter((file) => file === fromRel || file.startsWith(`${fromRel}/`));
  return [...new Set(moved.map((file) => dirOf(toRel + file.slice(fromRel.length))))];
}

/** The note's links; null when it is nested too deep to read them. */
function linksIn(content: string): readonly LinkRef[] | null {
  try {
    return scanLinks(content);
  } catch {
    return null;
  }
}

/** The links of every note; a note whose links cannot be read goes from `contents` to `unread`. */
function scanNotes(contents: Map<string, string>, unread: string[]): Map<string, readonly LinkRef[]> {
  const scanned = new Map<string, readonly LinkRef[]>();
  for (const [note, content] of [...contents]) {
    const links = linksIn(content);
    if (links === null) {
      contents.delete(note);
      unread.push(note);
    } else {
      scanned.set(note, links);
    }
  }
  return scanned;
}

/** The plan in which every attachment that goes along passed the test. */
async function settle(input: RenamePlanInput, request: RenameLinksRequest, mayTravel: TravelTest | undefined): Promise<RenamePlan> {
  const { fromVaultId, toVaultId } = request;
  const staying = new Set<string>();
  const passed = new Set<string>();
  for (;;) {
    const plan = planRename({ ...input, staying });
    const open = mayTravel === undefined ? [] : plan.assets.filter(({ from, to }) => !passed.has(`${from}\n${to}`));
    const refused = staying.size;
    for (const { from, to } of open) {
      if (await mayTravel?.({ from, to, fromVaultId, toVaultId })) {
        passed.add(`${from}\n${to}`);
      } else {
        staying.add(from.toLowerCase());
      }
    }
    // An attachment that stays may leave its place to another one, which is then tested too.
    if (staying.size === refused) {
      return plan;
    }
  }
}

/** The note's new text over what it holds now, the attachments going where they were planned to; null: nothing to change. */
function replan(patch: LinkPatch, planned: PlanResult, content: string): string | null {
  const contents = new Map(planned.contents).set(patch.path, content);
  const links = linksIn(content);
  if (links === null) {
    throw new Error(LINKS_UNREAD);
  }
  const scanned = new Map(planned.input.scanned).set(patch.path, links);
  const again = planRename({ ...planned.input, contents, scanned, assets: planned.plan.assets });
  return again.patches.find((p) => p.path === patch.path)?.after ?? null;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** What one plan read and decided. */
interface PlanResult {
  readonly plan: RenamePlan;
  readonly buffered: ReadonlySet<string>;
  readonly notes: Map<string, HeldNote>;
  readonly unread: string[];
  readonly contents: Map<string, string>;
  readonly input: RenamePlanInput;
}

function dirOf(path: string): string {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
}
