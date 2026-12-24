import type {
  MainPluginContext,
  MainPluginModule,
  SectionSearchProvider,
  SectionSearchScope,
  TagEntry,
} from '../../../shared/plugin-api';
import type { TagPrefixStyle } from '../../../shared/tag-style';
import { normalizeTagRoles } from '../../../shared/tag-roles';
import type { TagRoleStyle } from '../../../shared/tag-roles';
import { diffStats, lineDiff } from '../../../shared/text-diff';
import type { DiffRow } from '../../../shared/text-diff';
import {
  buildTextMatcher,
  chatsDirsOf,
  filterChatHits,
  patchContent,
  replaceInNote,
} from '../shared/search';
import type { TagSearchQuery } from '../shared/search';
import { normalizeTagName, renameTagInContent } from '../shared/rename';
import { normalizePrefixRows } from '../shared/prefix-config';
import { shownVaultRounds, unreadNames } from '../../../shared/shown-indexes';
import { shownVaultQueue } from '../../../shared/shown-vault';
import { unindexedVaults, unreadPlacesOf } from '../../../shared/swept-note-index';
import { TagIndex } from './tag-index';
import { writePatches } from './write-patches';
import { noteKey, type ApplyResult, type NoteRef } from '../shared/file-changes';
import { inTemplateFolder } from '../../../shared/template-folders';
import { searchSectionPage } from './section-pages';
import { DEFAULT_CHATS_DIR } from '../../../shared/structural-folders';

/**
 * The Tags plugin's main entry (ADR-0017, converted in ADR-0044,
 * per-vault since milestone 33): owns one tag index per registered vault,
 * feeds them through the save-hook and vault-change registries, and
 * registers the section-search provider that MCP's `vault_search`, the
 * SDK's `api.search` and the base tag vocabulary service read. Also owns
 * the tag prefix colors (Settings → Tags, per-plugin config), the
 * cross-file replace backend, the tag rename / merge backend
 * (milestone 53, Settings → Tags over the same guarded writes).
 * Find → Summarize went with req-481.
 */

/** Which notes a request covers: those it names (all when it names none) minus those it leaves out. */
function noteFilter(request: { files?: readonly NoteRef[]; exclude?: readonly NoteRef[] }): (note: NoteRef) => boolean {
  const only = request.files === undefined ? null : new Set(request.files.map(noteKey));
  const out = new Set((request.exclude ?? []).map(noteKey));
  return (note) => (only === null || only.has(noteKey(note))) && !out.has(noteKey(note));
}

const plugin: MainPluginModule = {
  async activate(ctx: MainPluginContext) {
    const index = new TagIndex(
      (request) => ctx.vault.sweepNotes(request),
      () => [ctx.appConfig.get().templates.dir, ctx.appConfig.get().templates.promptsDir],
    );

    const activeVaultId = async (): Promise<string | null> => {
      const vaults = await ctx.vault.listVaults();
      return vaults.find((v) => v.active)?.id ?? null;
    };

    /** Every index change: the core pulls the vocabulary again. */
    const announce = (): void => {
      ctx.search.notifyChanged();
    };

    // note:save -> incremental re-index of that vault's map. Fires for EVERY
    // vault — the per-vault maps made the old boot-race vault guard
    // (`indexVaultId`) unnecessary.
    const inOrder = shownVaultQueue(ctx.vault, (message) => ctx.log(message, 'error'));
    ctx.save.onNoteSaved((event) => {
      inOrder(event.vaultId, () => {
        index.reindexFile(event.vaultId, event.path, event.content);
        announce();
      });
    });

    // Vault lifecycle. Scoped events (`vaultId` present) touch exactly that
    // vault's map; the registry-level round (a vault-less `refresh`, renames
    // — content moved in or out of index scope) rebuilds every vault and
    // drops the indexes of unregistered ones.
    const rebuildAll = shownVaultRounds(ctx.vault, index, announce);

    ctx.vault.onChanged((event) => {
      const { vaultId } = event;
      if (event.kind === 'delete' && event.path !== undefined && vaultId !== undefined) {
        const gone = event.path;
        inOrder(vaultId, () => {
          index.removeFile(vaultId, gone);
          announce();
        });
        return;
      }
      if (event.kind === 'write' && event.path !== undefined && vaultId !== undefined) {
        inOrder(vaultId, () => {
          return ctx.vault
            .read(event.path as string, { vaultId })
            .then((content) => {
              index.reindexFile(vaultId, event.path as string, content);
              // The renderer's vault:changed pull can outrun this async
              // re-read and render a stale row — the push after the
              // mutation lets it re-pull the settled state.
              announce();
            })
            .catch(() => {
              index.removeFile(vaultId, event.path as string);
              announce();
            });
        });
        return;
      }
      // A round scoped to one vault (a rename, a folder delete, a copy)
      // re-sweeps that vault alone (D-161); a vault-less round is the
      // registry's and rebuilds every vault.
      if (vaultId !== undefined) {
        inOrder(vaultId, () => {
          void index.requestRebuild(vaultId, { force: event.force === true }).then(() => announce());
        });
        return;
      }
      void rebuildAll(event.force === true);
    });

    // -- Prefix colors and tag roles (Settings → Tags, per-plugin config) ----

    // Config lives in the (async) per-plugin store; the provider's
    // `styles()` is synchronous, so the rows are cached here and refreshed
    // whenever the settings page announces a change.
    // The tag roles (req-595) are read first: a free row that
    // holds a role's prefix is dropped, the role wins.
    let prefixes: TagPrefixStyle[] = [];
    let roles: TagRoleStyle[] = normalizeTagRoles(undefined);
    const reloadPrefixes = async (): Promise<void> => {
      roles = normalizeTagRoles(await ctx.config.get<unknown>('prefixRoles'));
      prefixes = normalizePrefixRows(await ctx.config.get<unknown>('prefixColors'), roles);
    };
    await reloadPrefixes();

    /** The vaults of the active workspace a scope covers; omitted = the active vault. */
    const coveredIds = async (scope: SectionSearchScope | undefined): Promise<string[]> =>
      (await ctx.vault.listVaults())
        .filter((v) => (scope === undefined ? v.active : scope.kind === 'all' || (scope.kind === 'vaults' ? scope.vaultIds.includes(v.id) : v.id === scope.vaultId)))
        .map((v) => v.id);

    /** Waits for the first round of the scope's vaults; the ids of those that could not be indexed. */
    const whenIndexed = async (scope: SectionSearchScope | undefined): Promise<string[]> => {
      const ids = await coveredIds(scope);
      const waits = ids.some((id) => index.state(id) !== 'ready');
      const failed = await unindexedVaults(ids, (id) => index.ready(id));
      if (waits) {
        announce();
      }
      return failed;
    };

    /** What the owner is told could not be read of these vaults. */
    const namesOfUnread = async (ids: readonly string[], missed: Parameters<typeof unreadNames>[1] = index): Promise<string[]> =>
      unreadNames((await ctx.vault.listVaults()).filter((v) => ids.includes(v.id)), missed, (count) => ctx.i18n.t('search.unread_more', { count }));

    // The panel does not wait: it asks whether what it shows is complete, and waits beside it.
    ctx.ipc.handle('index-state', async (payload) => {
      const ids = await coveredIds((payload as { scope?: SectionSearchScope } | undefined)?.scope);
      const unread = await namesOfUnread(ids);
      return { building: ids.some((id) => index.state(id) === 'building'), ...(unread.length > 0 && { unread }), ...(index.ignoresSome(ids) && { ignoresSome: true }) };
    });
    ctx.ipc.handle('ignored-notes', async (payload) => index.ignoredAmong((payload as { notes: readonly NoteRef[] }).notes));
    ctx.ipc.handle('index-ready', async (payload) => {
      await whenIndexed((payload as { scope?: SectionSearchScope } | undefined)?.scope);
      return {};
    });

    // The provider MCP's `vault_search`, the SDK's `api.search` and the base
    // tag vocabulary service all read. The default scope resolves the active
    // vault at CALL time — no cached active id, no boot race.
    // D-163: pages of snippets, the words of a question in one pass, a
    // section's text on demand -- the Find panel reads these.
    const provider: SectionSearchProvider = {
      search: async (query, scope) => index.search(query, scope, await activeVaultId()),
      whenIndexed,
      unread: async (scope) => unreadPlacesOf(await coveredIds(scope), index),
      searchPage: async (query, scope, page) => {
        const vaults = await ctx.vault.listVaults();
        const chatsDirs = chatsDirsOf(vaults);
        return searchSectionPage(index, query, scope, page, {
          activeVaultId: vaults.find((v) => v.active)?.id ?? null,
          chatsDirOf: (vaultId) => chatsDirs.get(vaultId) ?? DEFAULT_CHATS_DIR,
        });
      },
      vocabulary: () => index.getVocabulary(),
      styles: () => ({ prefixes, roles }),
    };
    ctx.search.registerSectionSearch(provider);

    // -- Plugin backend (panel + settings page) ------------------------------

    // Config writes go through the write-through store; the page pokes this
    // afterwards: re-read the rows, then push so pills/chips recolor
    // everywhere.
    ctx.ipc.handle('colors-changed', async () => {
      await reloadPrefixes();
      ctx.search.notifyChanged();
      return {};
    });

    interface ReplaceRequest {
      query?: TagSearchQuery;
      replacement?: string;
      scope?: SectionSearchScope;
      /** A preview: only these files (one hit's file). An apply: the confirmed notes. */
      files?: readonly NoteRef[];
      /** Notes left out: their tabs hold unsaved text, which the window changes itself. */
      exclude?: readonly NoteRef[];
      /**
       * Leave chat notes alone — the panel's "Include chats" toggle is off,
       * so a replace must not rewrite files the result list never showed.
       */
      excludeChats?: boolean;
    }

    interface ReplaceOpDto {
      vaultId: string;
      path: string;
      /** Replacements actually applied. */
      occurrences: number;
      /** Sections matched (freshly computed, right now). */
      sections: number;
      added: number;
      removed: number;
      diff: DiffRow[];
    }

    const queryOf = (request: { query?: TagSearchQuery }): TagSearchQuery => ({
      tags: Array.isArray(request.query?.tags) ? (request.query?.tags as string[]) : [],
      text: typeof request.query?.text === 'string' ? request.query.text : '',
      ...(request.query?.match !== undefined ? { match: request.query.match } : {}),
    });

    /** `unreplaced`: notes with a shown match in which nothing can be replaced. */
    const computeOps = async (request: ReplaceRequest): Promise<{ ops: ReplaceOpDto[]; unreplaced: NoteRef[] }> => {
      const query = queryOf(request);
      const matcher = buildTextMatcher(query);
      if (!matcher.ok) {
        // An invalid regex is a user-facing message, not an exception diet.
        throw new Error(matcher.error);
      }
      const hits = filterChatHits(
        index.search(query, request.scope, await activeVaultId()),
        request.excludeChats !== true,
        chatsDirsOf(await ctx.vault.listVaults()),
      );
      const isWanted = noteFilter(request);

      const groups = new Map<string, { vaultId: string; path: string }>();
      for (const hit of hits) {
        if (hit.vaultId === undefined) {
          continue;
        }
        const note = { vaultId: hit.vaultId, path: hit.path };
        if (!isWanted(note)) {
          continue;
        }
        groups.set(noteKey(note), note);
      }

      const ops: ReplaceOpDto[] = [];
      const unreplaced: NoteRef[] = [];
      for (const { vaultId, path } of groups.values()) {
        let content: string;
        try {
          content = await ctx.vault.read(path, { vaultId });
        } catch {
          continue; // Gone or unreadable since the search — nothing to replace.
        }
        // replaceInNote re-matches the file's sections against THIS content,
        // so what gets replaced is what matches NOW, not at search time.
        const { patch, unreplaced: left } = replaceInNote(path, content.replace(/\r\n/g, '\n'), query, request.replacement ?? '');
        if (left > 0) {
          unreplaced.push({ vaultId, path });
        }
        if (patch === null) {
          continue;
        }
        ops.push({
          vaultId,
          path,
          occurrences: patch.occurrences,
          sections: patch.sections,
          ...diffStats(patch.before, patch.after),
          diff: lineDiff(patch.before, patch.after),
        });
      }
      return { ops, unreplaced };
    };

    ctx.ipc.handle('replace-preview', async (payload) => {
      const request = (payload ?? {}) as ReplaceRequest;
      try {
        return { ok: true as const, ...(await computeOps(request)) };
      } catch (error) {
        return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
      }
    });

    // Applying goes by the confirmed notes, not by a new search: one that is
    // gone or no longer matches is then named instead of falling out unseen.
    ctx.ipc.handle('replace-apply', async (payload): Promise<ApplyResult> => {
      const request = (payload ?? {}) as ReplaceRequest;
      try {
        const query = queryOf(request);
        const matcher = buildTextMatcher(query);
        if (!matcher.ok) {
          throw new Error(matcher.error);
        }
        return await writePatches(ctx.vault, request.files ?? [], (text, path) => patchContent(path, text, query, request.replacement ?? ''), ctx.log);
      } catch (error) {
        return { applied: [], skipped: [], error: error instanceof Error ? error.message : String(error) };
      }
    });

    // -- Tag rename / merge (Settings → Tags, milestone 53) -------------------

    /**
     * `tag-list` reply: the vault registry plus each vault's vocabulary. Waits for the first round, so a rename
     * does not leave a vault out unseen; `unread` names what could not be read.
     */
    ctx.ipc.handle('tag-list', async () => {
      await whenIndexed({ kind: 'all' });
      const vaults = await ctx.vault.listVaults();
      const unread = await namesOfUnread(vaults.map((v) => v.id));
      const tags: Record<string, TagEntry[]> = {};
      for (const vault of vaults) {
        tags[vault.id] = index.vocabularyFor(vault.id);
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
      return { ...rename, ops, ignored, unread: await namesOfUnread(rename.vaultIds, { unread: (id) => missed.get(id) ?? [] }) };
    };

    ctx.ipc.handle('rename-preview', async (payload) => {
      const request = (payload ?? {}) as RenameRequest;
      try {
        const { ops, to, unread, ignored } = await computeRenameOps(request);
        // "Merge" = the target tag already exists in a touched vault.
        const merged = ops.some((op) =>
          index.vocabularyFor(op.vaultId).some((t) => t.tag === to),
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

    // No initial build here: activation must not block on a full-vault
    // scan. The registry-level refresh round that follows activation (the
    // vault-less `refresh` above) kicks off the boot builds in the
    // background; after each finished sweep the core re-pulls the vocabulary.
  },
};

export default plugin;
