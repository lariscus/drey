import type { MainPluginContext, MainPluginModule, SectionSearchProvider, TagEntry } from '../../../shared/plugin-api';
import type { TagPrefixStyle } from '../../../shared/tag-style';
import { normalizeTagRoles } from '../../../shared/tag-roles';
import type { TagRoleStyle } from '../../../shared/tag-roles';
import { diffStats, lineDiff } from '../../../shared/text-diff';
import type { DiffRow } from '../../../shared/text-diff';
import { normalizeTagName, renameTagInContent } from '../shared/rename';
import { normalizePrefixRows } from '../shared/prefix-config';
import { openTags } from './open-tags';
import { tagsGuide } from './tags-guide';
import { unreadNames } from '../../../shared/shown-indexes';
import { noteFilter, type ApplyResult, type NoteRef } from '../../../shared/note-changes/file-changes';
import { writePatches } from '../../../shared/note-changes/write-patches';
import { inTemplateFolder } from '../../../shared/template-folders';

/**
 * The Tags plugin's main entry (ADR-0017): the prefix colors and the tag
 * roles (Settings → Tags, per-plugin config), which it hands to the base, and
 * the rename and merge of a tag across notes. It tells a model how the owner writes tags (`tags-guide.ts`). The tags themselves are read
 * from the index of Search, which is a part of the base.
 */

/** What the index could not read, by folder: `''` for a folder it could not list. */
async function gapsOf(index: SectionSearchProvider | null): Promise<ReadonlyMap<string, string[]>> {
  const gaps = new Map<string, string[]>();
  const missed = [...((await index?.whenIndexed?.({ kind: 'all' })) ?? []).map((vaultId) => ({ vaultId, path: '' })), ...((await index?.unread?.({ kind: 'all' })) ?? [])];
  for (const { vaultId, path } of missed) {
    gaps.set(vaultId, [...(gaps.get(vaultId) ?? []), path]);
  }
  return gaps;
}

const plugin: MainPluginModule = {
  async activate(ctx: MainPluginContext) {
    const vocabularyOf = (vaultId: string): readonly TagEntry[] => ctx.search.queryProvider()?.vocabularyOf?.(vaultId) ?? [];

    // -- Prefix colors and tag roles (Settings → Tags, per-plugin config) ----

    // Config lives in the (async) per-plugin store and the base asks for the
    // styles synchronously, so the rows are cached here and refreshed whenever
    // the settings page announces a change. The tag roles are read first: a
    // free row that holds a role's prefix is dropped, the role wins.
    let prefixes: TagPrefixStyle[] = [];
    let roles: TagRoleStyle[] = normalizeTagRoles(undefined);
    const reloadPrefixes = async (): Promise<void> => {
      roles = normalizeTagRoles(await ctx.config.get<unknown>('prefixRoles'));
      prefixes = normalizePrefixRows(await ctx.config.get<unknown>('prefixColors'), roles);
    };
    await reloadPrefixes();
    ctx.search.registerTagStyles(() => ({ prefixes, roles }));
    ctx.guides.register(
      tagsGuide({
        styles: () => ({ prefixes, roles }),
        openTags: (vaultIds, signal) => openTags({ provider: () => ctx.search.queryProvider(), vault: ctx.vault }, vaultIds, signal),
      }),
    );

    ctx.ipc.handle('colors-changed', async () => {
      await reloadPrefixes();
      ctx.search.notifyChanged();
      return {};
    });

    /** What the owner is told could not be read of these vaults. */
    const namesOfUnread = async (ids: readonly string[], missed: ReadonlyMap<string, readonly string[]>): Promise<string[]> =>
      unreadNames((await ctx.vault.listVaults()).filter((v) => ids.includes(v.id)), { unread: (id) => missed.get(id) ?? [] }, (count) => ctx.i18n.t('search.unread_more', { count }));

    // -- Tag rename / merge (Settings → Tags, milestone 53) -------------------

    /**
     * `tag-list` reply: the vault registry plus each vault's vocabulary. Waits for the first round, so a rename
     * does not leave a vault out unseen; `unread` names what could not be read.
     */
    ctx.ipc.handle('tag-list', async () => {
      const missed = await gapsOf(ctx.search.queryProvider());
      const vaults = await ctx.vault.listVaults();
      const unread = await namesOfUnread(vaults.map((v) => v.id), missed);
      const tags: Record<string, readonly TagEntry[]> = {};
      for (const vault of vaults) {
        tags[vault.id] = vocabularyOf(vault.id);
      }
      return { vaults, tags, unread };
    });

    interface RenameRequest {
      from?: string;
      to?: string;
      includeDescendants?: boolean;
      /** Absent: every vault. */
      vaults?: string[];
      /** As in a replace. */
      files?: readonly NoteRef[];
      exclude?: readonly NoteRef[];
    }

    interface RenameOpDto {
      vaultId: string;
      path: string;
      /** Tag tokens rewritten (merged-away duplicates included). */
      occurrences: number;
      added: number;
      removed: number;
      diff: DiffRow[];
    }

    type ValidRename = {
      ok: true;
      from: string;
      to: string;
      includeDescendants: boolean;
      vaultIds: string[];
    };

    /** Validates the request against the registry, or says why not. */
    const renameOf = async (request: RenameRequest): Promise<ValidRename | { ok: false; error: string }> => {
      const from = normalizeTagName(typeof request.from === 'string' ? request.from : '');
      const to = normalizeTagName(typeof request.to === 'string' ? request.to : '');
      if (from === null) {
        return { ok: false, error: 'The tag to rename is not a valid tag name.' };
      }
      if (to === null) {
        return { ok: false, error: 'The new name is not a valid tag name (and "task" is reserved).' };
      }
      if (to === from) {
        return { ok: false, error: 'The new name is the same as the old one.' };
      }
      const vaults = await ctx.vault.listVaults();
      const wanted = Array.isArray(request.vaults) ? new Set(request.vaults) : null;
      const vaultIds = vaults.filter((v) => wanted === null || wanted.has(v.id)).map((v) => v.id);
      if (vaultIds.length === 0) {
        return { ok: false, error: 'No vault is selected.' };
      }
      return {
        ok: true,
        from,
        to,
        includeDescendants: request.includeDescendants !== false,
        vaultIds,
      };
    };

    /**
     * The rename ops over every selected vault: templates folders are
     * skipped (same exclusion as the index), each file is read and patched
     * fresh — the same TOCTOU stance as the text replace.
     */
    const computeRenameOps = async (request: RenameRequest): Promise<ValidRename & { ops: RenameOpDto[]; unread: string[]; ignored: NoteRef[] }> => {
      const rename = await renameOf(request);
      if (!rename.ok) {
        throw new Error(rename.error);
      }
      const excludedDirs = [ctx.appConfig.get().templates.dir, ctx.appConfig.get().templates.promptsDir];
      const isWanted = noteFilter(request);
      const ops: RenameOpDto[] = [];
      const missed = new Map<string, string[]>();
      const ignored: NoteRef[] = [];
      for (const vaultId of rename.vaultIds) {
        const unread: string[] = [];
        missed.set(vaultId, unread);
        let paths: readonly string[];
        try {
          paths = await ctx.vault.listMarkdownFiles({
            vaultId,
            searchable: true,
            gaps: (gaps) => {
              unread.push(...gaps.unread.filter((folder) => !inTemplateFolder(`${folder}/any.md`, excludedDirs)));
              ignored.push(...(request.exclude ?? []).filter((note) => note.vaultId === vaultId && gaps.isIgnored(note.path)));
            },
          });
        } catch {
          unread.push('');
          continue;
        }
        for (const path of paths) {
          if (inTemplateFolder(path, excludedDirs) || !isWanted({ vaultId, path })) {
            continue;
          }
          let content: string;
          try {
            content = await ctx.vault.read(path, { vaultId });
          } catch (error) {
            if ((error as NodeJS.ErrnoException | null)?.code !== 'ENOENT') {
              unread.push(path);
            }
            continue;
          }
          const patch = renameTagInContent(
            content.replace(/\r\n/g, '\n'),
            rename.from,
            rename.to,
            rename.includeDescendants,
          );
          if (patch === null) {
            continue;
          }
          ops.push({
            vaultId,
            path,
            occurrences: patch.occurrences,
            ...diffStats(patch.before, patch.after),
            diff: lineDiff(patch.before, patch.after),
          });
        }
      }
      return { ...rename, ops, ignored, unread: await namesOfUnread(rename.vaultIds, missed) };
    };

    ctx.ipc.handle('rename-preview', async (payload) => {
      const request = (payload ?? {}) as RenameRequest;
      try {
        const { ops, to, unread, ignored } = await computeRenameOps(request);
        // "Merge" = the target tag already exists in a touched vault.
        const merged = ops.some((op) =>
          vocabularyOf(op.vaultId).some((t) => t.tag === to),
        );
        return { ok: true as const, ops, unread, ignored, ...(merged ? { merged: true as const } : {}) };
      } catch (error) {
        return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
      }
    });

    ctx.ipc.handle('rename-apply', async (payload): Promise<ApplyResult> => {
      const request = (payload ?? {}) as RenameRequest;
      try {
        const rename = await renameOf(request);
        if (!rename.ok) {
          throw new Error(rename.error);
        }
        const { from, to, includeDescendants } = rename;
        return await writePatches(
          ctx.vault,
          request.files ?? [],
          (text) => renameTagInContent(text, from, to, includeDescendants),
          ctx.log,
        );
      } catch (error) {
        return { applied: [], skipped: [], error: error instanceof Error ? error.message : String(error) };
      }
    });

    ctx.log('activated');
  },
};

export default plugin;
