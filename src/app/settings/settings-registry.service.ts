import { refuseTaken } from '../../../shared/taken-id';
import { warnInLog } from '../services/log.service';
import { Injectable, Signal, Type, computed, inject, signal } from '@angular/core';
import type { PluginSettingsPageContrib, Unsubscribe, WorkspaceSettingsCardContrib } from '../../../shared/plugin-api/renderer';
import { SettingsAbout } from './about/settings-about';
import { I18nService } from '../i18n';
import { PiaPresence } from '../services/pia-presence.service';
import { SettingsAppearance } from './appearance/settings-appearance';
import { ServiceClient } from './service/service-client';
import { SettingsBackgroundService } from './service/settings-background-service';
import { SettingsDaily } from './daily/settings-daily';
import { SettingsDockWidgets } from './dock-widgets/settings-dock-widgets';
import { SettingsAssistant } from './settings-assistant';
import { SettingsLlmPage } from './llm/settings-llm-page';
import { SettingsMcp } from './mcp/settings-mcp';
import { SettingsShortcuts } from './shortcuts/settings-shortcuts';
import { SettingsSpellcheck } from './spellcheck/settings-spellcheck';
import { SettingsVault } from './vault/settings-vault';
import { MemorySettings, MEMORY_SECTION } from './memory/memory-settings.service';
import { PROFILES_SECTION, PiaProfiles } from './profiles/profile-settings.service';
import { PluginFolders, PLUGIN_FOLDERS_SECTION } from './plugin-folders/plugin-folders.service';
import { WorkspaceSettingsNav } from './vault/workspace-settings-nav';
import { SettingsCategory } from './settings-category';
import { CORE_ENTRIES } from './core-settings-entries';
import type { SettingsSearchEntry, SettingsSearchSource } from './settings-model';

/**
 * The Settings screen's category registry — the data-driven list from
 * ADR-0016/ADR-0010, now runtime-extensible (ADR-0044): core categories
 * here, plugin pages appended through `api.ui.registerSettingsPage`.
 *
 * Order (req-33, req-491): the Core group has the look, the model and Pia first, the rest alphabetically; the Plugins
 * group is Panels and plugins, then the plugin pages
 * sorted by label; "About" stays last — so the list stays
 * predictable no matter what registers when.
 *
 * A plugin page renders through the host component its registrar passes
 * (`PluginSettingsHost` — handed in, not imported, so this registry does
 * not depend on the plugin host that depends on it) and saves through its
 * own API (`api.settings` / `api.appConfig`); the core categories write
 * `SettingsService`'s self-saving draft. Either way a change applies as it
 * is made.
 */
@Injectable({ providedIn: 'root' })
export class SettingsCategoryRegistry {
  private readonly i18n = inject(I18nService);
  private readonly workspaceNav = inject(WorkspaceSettingsNav);
  private readonly core = coreCategories(this.i18n, this.workspaceNav, inject(PluginFolders), inject(MemorySettings), inject(PiaProfiles));
  private readonly pia = inject(PiaPresence);
  private readonly about = aboutCategory(this.i18n);
  private readonly pluginPages = signal<readonly SettingsCategory[]>([]);
  private readonly cards = signal<readonly PluginSettingsCard[]>([]);
  private readonly pageContribs = new Map<string, PluginSettingsPageContrib>();
  private readonly workspaceCardList = signal<readonly WorkspaceSettingsCardContrib[]>([]);
  private readonly serviceClient = inject(ServiceClient);
  /** Drey Service runs parts that plugins bring: its page is there while one does, or while a service still runs. */
  private readonly serviceShown = signal(false);

  /** The plugins' cards on Settings → Workspace (SDK 1.100, req-600), in registration order. */
  readonly workspaceCards: Signal<readonly WorkspaceSettingsCardContrib[]> = this.workspaceCardList.asReadonly();

  /** The small plugins' sections of Settings → Panels and plugins (SDK 1.87 `placement: 'plugins'`), by label. */
  readonly pluginCards: Signal<readonly PluginSettingsCard[]> = computed(() =>
    [...this.cards()].sort((a, b) => a.contrib.label.localeCompare(b.contrib.label)),
  );

  readonly categories: Signal<readonly SettingsCategory[]> = computed(() => {
    const cards = this.pluginCards();
    const workspaceCards = this.workspaceCardList();
    const core = this.core
      .filter((c) => c.group === 'core' && (c.id !== SERVICE_ID || this.serviceShown()))
      .map((c) => (c.id === WORKSPACE_ID ? withWorkspaceCards(c, workspaceCards) : c.id === PIA_ID && !this.pia.on() ? switchedOff(c) : c));
    const widgets = this.core.find((c) => c.id === WIDGETS_ID);
    const plugins = [...this.pluginPages()].sort((a, b) => a.label.localeCompare(b.label));
    return [
      ...core,
      ...(widgets === undefined ? [] : [withCards(widgets, cards)]),
      ...plugins,
      this.about,
    ];
  });

  /** Every page with its sections and searchable settings -- what the search reads. */
  readonly searchSources: Signal<readonly SettingsSearchSource[]> = computed(() =>
    this.categories().map((c) => ({
      id: c.id,
      label: c.label,
      hint: c.hint,
      description: c.description,
      words: c.words,
      sections: c.sections,
      entries: c.entries ?? CORE_ENTRIES[c.id],
    })),
  );

  /** Asks whether Drey Service has anything to do: once the plugins have started, and whenever Settings opens. No answer: its page stays as it is. */
  async lookForService(): Promise<void> {
    try {
      const status = await this.serviceClient.status();
      this.serviceShown.set(status.hasParts || status.running);
    } catch (error) {
      console.warn('[drey] the state of Drey Service could not be read:', error);
    }
  }

  categoryFor(id: string): SettingsCategory | undefined {
    return this.categories().find((category) => category.id === id);
  }

  /**
   * Where an id opens (req-491): a page of its own, or the page and section a
   * merged page now lives on -- `tools` on Pia, `updates` on
   * About, a small plugin's page on Panels and plugins. Deep links and
   * `settings.open` keep working with the old ids.
   */
  resolve(id: string): { readonly category: string; readonly section: string | null } | undefined {
    if (this.categoryFor(id) !== undefined) {
      return { category: id, section: null };
    }
    const moved = MOVED_PAGES[id];
    if (moved !== undefined) {
      return moved;
    }
    if (this.cards().some((card) => card.contrib.id === id)) {
      return { category: WIDGETS_ID, section: id };
    }
    return this.categories().flatMap(({ id: category, sections }) => (sections ?? []).map((section) => ({ category, section: section.id }))).find(({ category, section }) => this.partId(category, section) === id);
  }

  /** The id that opens a page at one of its parts. */
  partId(category: string, section: string): string {
    return `${category}#${section}`;
  }

  /** The plugin contribution behind a registered page id (for `PluginSettingsHost`). */
  contribFor(id: string): PluginSettingsPageContrib | undefined {
    return this.pageContribs.get(id);
  }

  /**
   * `NgComponentOutlet` inputs for the selected category: `{ contrib }` for
   * a plugin page, `undefined` otherwise (core pages take no inputs). Keeps
   * the Settings screen itself ignorant of the plugin host.
   */
  inputsFor(id: string): Record<string, unknown> | undefined {
    const contrib = this.pageContribs.get(id);
    return contrib === undefined || contrib.placement === 'plugins' ? undefined : { contrib };
  }

  /** A plugin's card on Settings → Workspace (SDK 1.100, req-600); the id must be free. */
  registerWorkspaceCard(card: WorkspaceSettingsCardContrib): Unsubscribe {
    if (this.workspaceCardList().some((c) => c.id === card.id)) {
      return refuseTaken(warnInLog, 'workspace settings card', card.id); // i18n-ignore: a log line's noun
    }
    this.workspaceCardList.update((list) => [...list, card]);
    return () => this.workspaceCardList.update((list) => list.filter((c) => c !== card));
  }

  registerPluginPage(page: PluginSettingsPageContrib, component: Type<unknown>): Unsubscribe {
    const existing = this.contribFor(page.id);
    if (existing !== undefined || this.core.some((c) => c.id === page.id) || page.id in MOVED_PAGES) {
      return refuseTaken(warnInLog, 'settings page', page.id); // i18n-ignore: a log line's noun
    }
    this.pageContribs.set(page.id, page);
    if (page.placement === 'plugins') {
      this.cards.update((list) => [...list, { contrib: page, component }]);
      return () => {
        this.pageContribs.delete(page.id);
        this.cards.update((list) => list.filter((card) => card.contrib.id !== page.id));
      };
    }
    this.pluginPages.update((list) => [
      ...list,
      {
        id: page.id,
        label: page.label,
        hint: page.hint,
        description: page.description,
        sections: page.sections,
        entries: page.entries,
        component,
        group: 'plugins',
      },
    ]);
    return () => {
      this.pageContribs.delete(page.id);
      this.pluginPages.update((list) => list.filter((c) => c.id !== page.id));
    };
  }
}

/** A small plugin's settings, drawn as a section of Panels and plugins. */
export interface PluginSettingsCard {
  readonly contrib: PluginSettingsPageContrib;
  /** The host component (`PluginSettingsHost`), handed in by the registrar. */
  readonly component: Type<unknown>;
}

/** Settings, Pia: switched off, its page has no parts, and the search finds her switch (ADR-0219). */
const PIA_ID = 'assistant';
const switchedOff = (page: SettingsCategory): SettingsCategory => ({ ...page, sections: undefined, entries: CORE_ENTRIES[PIA_ID]?.slice(0, 1) });

const WIDGETS_ID = 'widgets';
const SERVICE_ID = 'service';
/** Settings → Workspace keeps the id of the page it replaced (ADR-0116). */
const WORKSPACE_ID = 'vault';

/** Settings → Workspace with the plugins' cards as sections before a workspace's *Links* (req-602) and their rows searchable (req-600). */
function withWorkspaceCards(page: SettingsCategory, cards: readonly WorkspaceSettingsCardContrib[]): SettingsCategory {
  if (cards.length === 0) {
    return page;
  }
  const sections = [...(page.sections ?? [])];
  const at = sections.findIndex((section) => section.id === 'workspace-links');
  sections.splice(at < 0 ? sections.length : at, 0, ...cards.map((card) => ({ id: card.id, label: card.label })));
  const entries: SettingsSearchEntry[] = [...(page.entries ?? CORE_ENTRIES[WORKSPACE_ID] ?? [])];
  for (const card of cards) {
    for (const entry of card.entries ?? []) {
      entries.push({ key: entry.key, label: entry.label, description: entry.description, section: card.id });
    }
  }
  return { ...page, sections, entries };
}

/** Ids that open a page at a section, most of them pages merged into another one (req-491). */
const MOVED_PAGES: Readonly<Record<string, { readonly category: string; readonly section: string }>> = {
  tools: { category: 'assistant', section: 'tools' },
  web: { category: 'assistant', section: 'web' },
  // Never a page of its own: a plugin that knows Pia's memory leads there.
  'assistant-memory': { category: 'assistant', section: 'memory' },
  updates: { category: 'about', section: 'updates' },
  // req-494: a project is a workspace — the old Projects links open Settings → Workspace.
  projects: { category: 'vault', section: 'workspaces' },
  // req-527: Settings → Entry format and Settings → Templates are gone; their links open where the rows went.
  entry: { category: 'daily', section: 'daily' },
  templates: { category: 'vault', section: 'notes' },
};

/** Panels and plugins with the small plugins' sections and settings appended. */
function withCards(widgets: SettingsCategory, cards: readonly PluginSettingsCard[]): SettingsCategory {
  if (cards.length === 0) {
    return widgets;
  }
  const entries: SettingsSearchEntry[] = [...(widgets.entries ?? CORE_ENTRIES[WIDGETS_ID] ?? [])];
  for (const { contrib } of cards) {
    entries.push({ key: contrib.id, label: contrib.label, description: contrib.hint, section: contrib.id });
    for (const entry of contrib.entries ?? []) {
      entries.push({ key: entry.key, label: entry.label, description: entry.description, section: contrib.id });
    }
  }
  return {
    ...widgets,
    sections: [
      ...(widgets.sections ?? []),
      ...cards.map(({ contrib }) => ({ id: contrib.id, label: contrib.label })),
    ],
    entries,
  };
}

/** Core categories: Appearance, the model and Pia first, then in alphabetical label order (req-33); Panels and plugins heads the Plugins group (req-491). */
function coreCategories(i18n: I18nService, workspaceNav: WorkspaceSettingsNav, folders: PluginFolders, memory: MemorySettings, profiles: PiaProfiles): readonly SettingsCategory[] {
  return [
    {
      id: 'appearance',
      label: i18n.t('settings.appearance.title'),
      hint: i18n.t('settings.appearance.hint'),
      component: SettingsAppearance,
      words: 'light dark theme mode zoom font size',
      group: 'core',
    },
    {
      id: 'llm',
      label: i18n.t('settings.llm.title'),
      hint: i18n.t('settings.llm.hint'),
      component: SettingsLlmPage,
      group: 'core',
    },
    {
      id: 'assistant',
      label: i18n.t('settings.assistant.title'),
      hint: i18n.t('settings.assistant.hint'),
      component: SettingsAssistant,
      // A page of a plugin folder, of a profile or of the memory may stand in place of the sections.
      reveal: () => {
        folders.page.set(null);
        memory.page.set(false);
        profiles.close();
      },
      group: 'core',
      sections: [
        { id: PROFILES_SECTION, label: i18n.t('settings.profiles.title') },
        { id: 'tools', label: i18n.t('settings.assistant.section.tools') },
        { id: 'web', label: i18n.t('settings.assistant.section.web') },
        { id: 'mcp-servers', label: i18n.t('settings.assistant.section.mcp_servers') },
        { id: PLUGIN_FOLDERS_SECTION, label: i18n.t('settings.folders.title') },
        { id: MEMORY_SECTION, label: i18n.t('settings.memory.title') },
        { id: 'skills', label: i18n.t('settings.skills.title') },
        { id: 'default-prompts', label: i18n.t('settings.default_prompts.title') },
      ],
    },
    {
      id: 'daily',
      label: i18n.t('settings.daily.title'),
      hint: i18n.t('settings.daily.hint'),
      component: SettingsDaily,
      group: 'core',
    },
    {
      id: SERVICE_ID,
      label: i18n.t('settings.service.title'),
      hint: i18n.t('settings.service.hint'),
      component: SettingsBackgroundService,
      group: 'core',
    },
    {
      id: 'shortcuts',
      label: i18n.t('settings.shortcuts.title'),
      hint: i18n.t('settings.shortcuts.hint'),
      component: SettingsShortcuts,
      group: 'core',
    },
    {
      id: 'mcp',
      label: i18n.t('settings.mcp.title'),
      hint: i18n.t('settings.mcp.hint'),
      component: SettingsMcp,
      group: 'core',
    },
    {
      id: 'spellcheck',
      label: i18n.t('settings.spellcheck.title'),
      hint: i18n.t('settings.spellcheck.hint'),
      component: SettingsSpellcheck,
      group: 'core',
    },
    {
      id: 'vault',
      label: i18n.t('settings.vault.title'),
      hint: i18n.t('settings.vault.hint'),
      component: SettingsVault,
      group: 'core',
      // req-602: a workspace's sections are on its own page; the nav lists what the open page shows.
      reveal: (section) => workspaceNav.reveal(section),
      sections: [
        { id: 'general', label: i18n.t('settings.vault.section.general') },
        { id: 'external', label: i18n.t('settings.vault.section.external') },
        { id: 'links', label: i18n.t('settings.vault.section.links') },
        { id: 'history', label: i18n.t('settings.vault.section.history') },
        { id: 'workspaces', label: i18n.t('workspace.settings.list') },
        { id: 'sources', label: i18n.t('workspace.settings.sources') },
        { id: 'notes', label: i18n.t('workspace.settings.notes') },
        { id: 'workspace-links', label: i18n.t('settings.vault.section.links') },
        { id: 'definition', label: i18n.t('workspace.settings.definition') },
      ],
    },
    {
      id: WIDGETS_ID,
      label: i18n.t('settings.widgets.title'),
      hint: i18n.t('settings.widgets.hint'),
      component: SettingsDockWidgets,
      group: 'plugins',
      sections: [
        { id: 'panels', label: i18n.t('settings.widgets.section.panels') },
        { id: 'plugins', label: i18n.t('settings.widgets.section.plugins') },
      ],
    },
  ];
}

/** Always last — app metadata, not a feature category; holds Updates since req-491. */
function aboutCategory(i18n: I18nService): SettingsCategory {
  return {
    id: 'about',
    label: i18n.t('settings.about.title'),
    hint: i18n.t('settings.about.hint'),
    component: SettingsAbout,
    group: 'end',
    sections: [{ id: 'updates', label: i18n.t('settings.updates.title') }],
  };
}
