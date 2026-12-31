// i18n: catalog
import { i18n, type MessageKey } from '../../shared/i18n';

/** The settings of Drey by their place in `app-config.json`, as Settings calls them. The longest place that fits counts. */
const NAMES: Readonly<Record<string, MessageKey>> = {
  'llm.enabled': 'settings.llm.enable',
  'llm.provider': 'settings.llm.provider',
  'llm.baseUrl': 'settings.llm.base_url',
  'llm.apiKeys': 'settings.llm.api_key',
  'llm.model': 'settings.llm.model',
  'llm.maxOutputTokens': 'settings.llm.max_output',
  'llm.contextWindows': 'settings.llm.context_window',
  'llm.mayReadPrivate': 'settings.llm.may_read_private',
  'llm.pluginModel': 'settings.llm.model',
  'llm.privateSources': 'settings.llm.may_read_private',
  spellcheck: 'settings.spellcheck.title',
  'editor.fontFamily': 'settings.appearance.editor_font',
  'editor.readableLineLength': 'settings.editor.readable_line',
  'editor.textSize': 'settings.editor.text_size',
  'editor.openDocuments': 'settings.tabs.open_documents',
  'editor.plantuml': 'settings.plantuml.status',
  'editor.alwaysShowMaps': 'settings.maps.always',
  'appearance.zoom': 'own_versions.setting.zoom',
  'appearance.accent': 'settings.appearance.accent',
  'appearance.theme': 'settings.appearance.theme',
  'appearance.codeColours': 'settings.appearance.code_colours',
  mcp: 'settings.mcp.title',
  'tools.maxRounds': 'settings.tools.rounds',
  'tools.tasks': 'settings.tools.tasks',
  'tools.templates': 'settings.tools.templates',
  'tools.vault': 'settings.tools.notes',
  profiles: 'settings.profiles.title',
  'tools.webSearch': 'settings.tools.web_search',
  'tools.webFetch': 'settings.tools.web_fetch',
  'tools.servers': 'settings.assistant.section.mcp_servers',
  daily: 'settings.daily.title',
  'templates.dir': 'settings.vault.templates_dir',
  'templates.promptsDir': 'settings.vault.prompts_dir',
  'vault.watch': 'settings.vault.watch',
  'vault.updateLinksOnRename': 'settings.vault.update_links',
  'vault.history': 'settings.vault.history',
  updates: 'settings.updates.title',
  widgets: 'settings.widgets.title',
  plugins: 'settings.widgets.title',
  keybindings: 'settings.shortcuts.title',
  budgets: 'settings.llm.budget',
};

/** Drey writes these itself. */
const OWN = [/^version$/, /^updates\.skippedVersion$/, /^mcp\.keys\.\d+\.lastUsed$/];

/** The name of a setting of Drey; null for what is none. */
export function nameOfSetting(place: string): string | null {
  if (OWN.some((own) => own.test(place))) {
    return null;
  }
  for (let start = place; start !== ''; start = start.slice(0, Math.max(0, start.lastIndexOf('.')))) {
    const key = NAMES[start];
    if (key !== undefined) {
      return i18n.t(key);
    }
  }
  return inWords(place);
}

/** What plugins note among their settings; nobody set it: the vaults that got the example prompts. */
const NOTED = [/^promptsSeeded(\.|$)/];

/** The name of a setting of a plugin or of Drey Service, of which only the key is known: `confirmClose` is "Confirm close". */
export function nameOfForeignSetting(owner: string, place: string): string | null {
  return NOTED.some((noted) => noted.test(place)) ? null : `${owner}: ${inWords(place)}`;
}

function inWords(place: string): string {
  const last = place.split('.').filter((part) => !/^\d+$/.test(part)).at(-1) ?? place;
  const words = last.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
