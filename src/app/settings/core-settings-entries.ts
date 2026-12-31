import { i18n } from '../../../shared/i18n';
import type { SettingsSearchEntry } from './settings-model';

const e = (key: string, label: string, description?: string): SettingsSearchEntry => ({ key, label, description });
/** An entry in a section of its page; the description holds search words, including a merged page's old ones (req-491). */
const s = (section: string, key: string, label: string, description?: string): SettingsSearchEntry => ({
  key,
  label,
  description,
  section,
});

/**
 * The searchable settings of the core pages (E13-22), by category id. The
 * Settings search matches label, description and key; a click opens the
 * page and scrolls to the element showing the label. A page not listed is
 * still found by its own label and hint.
 */
export const CORE_ENTRIES: Readonly<Record<string, readonly SettingsSearchEntry[]>> = {
  appearance: [
    e('theme', i18n.t('settings.appearance.theme'), 'System, Dark, Light or Washi'),
    e('codeColours', i18n.t('settings.appearance.code_colours'), 'Syntax highlighting, vivid or muted, code blocks'),
    e('accent', i18n.t('settings.appearance.accent'), 'Accent colour of buttons, links and the selected row'),
    e('editorFont', i18n.t('settings.appearance.editor_font'), 'Font of the note editor'),
    e('textSize', i18n.t('settings.editor.text_size'), i18n.t('settings.appearance.text_size_desc')),
    e('readableLine', i18n.t('settings.editor.readable_line'), i18n.t('settings.appearance.readable_line_desc')),
    e('openDocuments', i18n.t('settings.tabs.open_documents'), 'Tabs, replace the current tab, new tab, preview'),
    e('maps.always', i18n.t('settings.maps.always'), 'Map, places, OpenStreetMap'),
    e('plantuml.jar', i18n.t('settings.plantuml.jar'), 'PlantUML, diagrams, plantuml.jar'),
    e('plantuml.java', i18n.t('settings.plantuml.java'), 'PlantUML, Java, JAVA_HOME'),
  ],
  service: [
    e('service.enabled', i18n.t('settings.service.enabled.name'), i18n.t('settings.service.enabled.desc')),
    e('service.autostart', i18n.t('settings.service.autostart.name'), i18n.t('settings.service.autostart.desc')),
    e('service.idle', i18n.t('settings.service.idle.name'), i18n.t('settings.service.idle.desc')),
    e('service.tray', i18n.t('settings.service.tray.name')),
    e('service.load.seats', i18n.t('settings.service.load.seats.name'), i18n.t('settings.service.load.seats.desc')),
    e('service.load.low', i18n.t('settings.service.load.low.name')),
    e('service.load.quiet', i18n.t('settings.service.load.quiet.name'), i18n.t('settings.service.load.quiet.desc')),
    e('service.logs.level', i18n.t('settings.service.logs.level.name')),
    e('service.logs.folder', i18n.t('settings.service.logs.folder.name'), i18n.t('settings.service.logs.folder.desc')),
  ],
  daily: [
    e('daily.open', i18n.t('settings.daily.open_on_start'), i18n.t('settings.daily.open_hint')),
    e('daily.dir', i18n.t('settings.daily.folder'), i18n.t('settings.daily.folder_desc')),
    e('daily.entry', i18n.t('settings.daily.entry'), 'Entry block, entry.md, the / menu Entry row'),
  ],
  llm: [
    e('llm.enabled', i18n.t('settings.llm.enable'), 'LLM, language model'),
    e('llm.provider', i18n.t('settings.llm.provider'), 'LLM provider, local endpoint, OpenRouter, Anthropic, CLI'),
    e('llm.base-url', i18n.t('settings.llm.base_url'), 'Local endpoint, endpoint of the model server'),
    e('llm.api-key', i18n.t('settings.llm.api_key')),
    e('llm.budget', i18n.t('settings.llm.budget')),
    e('llm.model', i18n.t('settings.llm.model'), 'Model id'),
    e('llm.max-output', i18n.t('settings.llm.max_output'), 'Tokens, reply length'),
    e('llm.context-window', i18n.t('settings.llm.context_window'), 'Tokens, context length, budget'),
    e('llm.log', i18n.t('settings.llm.log.title'), 'Debug, curl'),
  ],
  assistant: [
    e('assistant.on', i18n.t('settings.assistant.title'), 'Assistant, chat, switch on, switch off'),
    e('assistant.name', i18n.t('settings.assistant.section.name'), 'Rename, call'),
    e('assistant.speaks-up', i18n.t('settings.pia.speaks_up'), i18n.t('settings.pia.speaks_up_hint')),
    s('profiles', 'assistant.profiles', i18n.t('settings.profiles.title'), 'Name, model, effort, instructions, rights, notes, read only, write, web'),
    s('tools', 'tools.rounds', i18n.t('settings.tools.rounds')),
    s('tools', 'tools.tasks', i18n.t('settings.tools.tasks')),
    s('tools', 'tools.templates', i18n.t('settings.tools.templates')),
    s('web', 'tools.web-search', i18n.t('settings.tools.web_search'), 'DuckDuckGo, SearXNG, search provider'),
    s('web', 'tools.web-fetch', i18n.t('settings.tools.web_fetch'), 'Read a page'),
    s('web', 'tools.blocked-sites', i18n.t('settings.tools.blocked_sites'), 'Bank, private pages, never read, block list'),
    s('web', 'tools.search-forms', i18n.t('settings.tools.search_forms'), 'Fill in, press, form, without a question'),
    s('web', 'tools.web-tabs', i18n.t('settings.tools.web_tabs'), 'Cookies, sign-in, browser tab'),
    s('mcp-servers', 'tools.mcp', i18n.t('settings.assistant.section.mcp_servers'), 'Model Context Protocol, external servers'),
    s('plugin-folders', 'assistant.plugin-folders', i18n.t('settings.folders.title'), 'Agent plugins, plugin.json, SKILL.md, mcp.json, tool servers'),
    s('memory', 'assistant.memory', i18n.t('settings.memory.title'), 'Remember, forget, about you, about the project, notes on me'),
    s('skills', 'assistant.skills', i18n.t('settings.skills.title'), 'Skill, prompt files, SKILL.md, by itself, the / menu'),
    s('default-prompts', 'prompts.defaults', i18n.t('settings.default_prompts.title'), 'Writing for you, senior architect, prompt layers, profile prompts, newer default'),
  ],
  mcp: [
    s('server', 'mcp.enabled', i18n.t('settings.mcp.enabled'), 'Vault_list, vault_search, vault_read, vault_edit tools'),
    s('server', 'mcp.http', i18n.t('settings.mcp.http'), 'Localhost, 127.0.0.1, stdio bridge'),
    s('server', 'mcp.port', i18n.t('settings.mcp.port')),
    s('server', 'mcp.ask-key', i18n.t('settings.mcp.ask_key'), 'Access key, token, bearer, authorization'),
    s('keys', 'mcp.keys', i18n.t('settings.mcp.keys'), 'Access key per program, add, renew, remove'),
    s('server', 'mcp.yolo', i18n.t('settings.mcp.yolo'), 'Apply writes without confirmation, diff'),
    s('client', 'mcp.client', i18n.t('settings.mcp.client'), 'Config snippet, Claude Desktop, stdio bridge'),
  ],
  vault: [
    s('notes', 'templates.dir', i18n.t('settings.vault.templates_dir'), 'Templates, the / menu Template row, Ctrl+T'),
    s('notes', 'templates.promptsDir', i18n.t('settings.vault.prompts_dir'), 'Prompts, the / menu Prompt row'),
    s('notes', 'workspace.chats', i18n.t('workspace.settings.chats'), 'Chat notes, conversations'),
    s('notes', 'workspace.daily', i18n.t('workspace.settings.daily'), 'Daily notes, journal'),
    s('repo-tools', 'workspace.deny', i18n.t('workspace.settings.deny'), 'Deny list, secrets, repository tools, .gitignore patterns'),
    s('definition', 'workspace.definition', i18n.t('workspace.settings.definition_in'), '.drey/workspace.md, definition'),
    s('external', 'vault.watch', i18n.t('settings.vault.watch'), 'File watcher, sync service, reload from disk'),
    s('links', 'vault.links', i18n.t('settings.vault.update_links'), 'Update links, attachments'),
    s('history', 'vault.history', i18n.t('settings.vault.history'), 'File history, versions'),
    s('history', 'vault.historyDays', i18n.t('settings.vault.history_days')),
  ],
  about: [
    s('updates', 'updates.check-on-start', i18n.t('settings.updates.check_on_start'), 'Automatic check, updates'),
    s('updates', 'updates.channel', i18n.t('settings.updates.channel'), 'Stable, development, pre-release channel, my versions, own versions'),
    s('updates', 'updates.status', i18n.t('settings.updates.check_now'), 'Update status, download, install, go back, last version that worked'),
  ],
  shortcuts: [e('shortcuts', 'Keyboard shortcuts', 'Commands, chords and quick capture')],
  widgets: [e('widgets', 'Panels and plugins', 'Toggle panels and plugins')],
  spellcheck: [
    e('spelling', i18n.t('settings.spellcheck.enabled'), 'Spelling, red wavy underline, correct a word'),
    e('spelling.language', i18n.t('settings.spellcheck.language'), 'Dictionaries and language'),
    s('dictionaries', 'spelling.dictionaries', i18n.t('settings.spellcheck.dictionaries'), 'Hunspell, .dic, .aff'),
    s('words', 'spelling.words', i18n.t('settings.spellcheck.words'), 'Personal words, dictionary words'),
  ],
};
