import type { MainPluginContext, MainPluginModule, SectionSearchProvider, SectionSearchScope } from '../../shared/plugin-api';
import type { NoteRef } from '../../shared/note-changes/file-changes';
import { unreadNames } from '../../shared/shown-indexes';
import { DEFAULT_CHATS_DIR } from '../../shared/structural-folders';
import { chatsDirsOf } from '../../shared/section-search/search';
import { unindexedVaults, unreadPlacesOf } from '../../shared/swept-note-index';
import { keepIndexCurrent } from './index-upkeep';
import { ReplaceBackend, type ReplaceRequest } from './replace-backend';
import { SectionIndex } from './section-index';
import { searchSectionPage } from './section-pages';

const scopeOf = (payload: unknown): SectionSearchScope | undefined => (payload as { scope?: SectionSearchScope } | undefined)?.scope;

/** Which folders of the open workspace a scope covers; none named = the active one. */
class Coverage {
  constructor(
    private readonly vault: MainPluginContext['vault'],
    private readonly index: SectionIndex,
    private readonly announce: () => void,
  ) {}

  async ids(scope: SectionSearchScope | undefined): Promise<string[]> {
    const covers = (id: string, active: boolean): boolean => {
      switch (scope?.kind) {
        case undefined:
          return active;
        case 'all':
          return true;
        case 'vaults':
          return scope.vaultIds.includes(id);
        case 'vault':
          return scope.vaultId === id;
      }
    };
    return (await this.vault.listVaults()).filter(({ id, active }) => covers(id, active)).map(({ id }) => id);
  }

  /** Waits for the first round of the covered folders; the ids of those that could not be indexed. */
  async whenIndexed(scope: SectionSearchScope | undefined): Promise<string[]> {
    const ids = await this.ids(scope);
    const waits = ids.some((id) => this.index.state(id) !== 'ready');
    const failed = await unindexedVaults(ids, (id) => this.index.ready(id));
    if (waits) {
      this.announce();
    }
    return failed;
  }
}

/** The seam that MCP's `vault_search`, the assistant, the plugins and the panel's own pages read. */
function providerOver(ctx: MainPluginContext, index: SectionIndex, coverage: Coverage): SectionSearchProvider {
  const activeId = (vaults: readonly { id: string; active: boolean }[]): string | null => vaults.find(({ active }) => active)?.id ?? null;
  return {
    search: async (query, scope) => index.search(query, scope, activeId(await ctx.vault.listVaults())),
    whenIndexed: (scope) => coverage.whenIndexed(scope),
    unread: async (scope) => unreadPlacesOf(await coverage.ids(scope), index),
    searchPage: async (query, scope, page) => {
      const vaults = await ctx.vault.listVaults();
      const chatsDirs = chatsDirsOf(vaults);
      return searchSectionPage(index, query, scope, page, {
        activeVaultId: activeId(vaults),
        chatsDirOf: (vaultId) => chatsDirs.get(vaultId) ?? DEFAULT_CHATS_DIR,
      });
    },
    vocabulary: () => index.getVocabulary(),
    vocabularyOf: (vaultId) => index.vocabularyFor(vaultId),
  };
}

/** What the panel asks beside its pages. It does not wait for the index: it asks how it stands, and waits beside it. */
function answerPanel(ctx: MainPluginContext, index: SectionIndex, coverage: Coverage): void {
  const replace = new ReplaceBackend(ctx.vault, index, (message) => ctx.log(message));
  ctx.ipc.handle('index-state', async (payload) => {
    const ids = await coverage.ids(scopeOf(payload));
    const vaults = (await ctx.vault.listVaults()).filter(({ id }) => ids.includes(id));
    const unread = unreadNames(vaults, index, (count) => ctx.i18n.t('search.unread_more', { count }));
    return {
      building: ids.some((id) => index.state(id) === 'building'),
      ...(unread.length > 0 && { unread }),
      ...(index.ignoresSome(ids) && { ignoresSome: true }),
    };
  });
  ctx.ipc.handle('index-ready', async (payload) => {
    await coverage.whenIndexed(scopeOf(payload));
    return {};
  });
  ctx.ipc.handle('ignored-notes', (payload) => index.ignoredAmong((payload as { notes: readonly NoteRef[] }).notes));
  ctx.ipc.handle('replace-preview', (payload) => replace.preview((payload ?? {}) as ReplaceRequest));
  ctx.ipc.handle('replace-apply', (payload) => replace.apply((payload ?? {}) as ReplaceRequest));
}

/**
 * Search's main half, a part of the base: the section index over the open workspace, the provider every reader of notes
 * asks, and Replace in the files. The plugin host activates it like a plugin, before the first one, so it reads and
 * writes through the same guards (Private folders, ignored files, conflicts, versions).
 */
export const searchPart: MainPluginModule = {
  activate(ctx) {
    const { appConfig, vault, search } = ctx;
    const index = new SectionIndex(
      (request) => vault.sweepNotes(request),
      () => [appConfig.get().templates.dir, appConfig.get().templates.promptsDir],
    );
    const announce = (): void => search.notifyChanged();
    const coverage = new Coverage(vault, index, announce);
    keepIndexCurrent(ctx, index, announce);
    search.registerSectionSearch(providerOver(ctx, index, coverage));
    answerPanel(ctx, index, coverage);
  },
};
