/**
 * req-934: the two languages (owner 2026-12-14). The **project language** is the workspace's (`language:` in
 * `.drey/workspace.md`): the ticket text taken over as a specification and the documents and notes written for the
 * project; comments, commit messages and UI strings follow the repository's own instructions first. A workspace
 * without the key is English (owner, 2026-12-14). The **conversation language** is the owner's general
 * preference (an app setting on this device, `conversation.language`): the language Pia answers in and agents write
 * to him in when no message of his says it ({@link conversationLanguageRule}, D-244). It is resolved through
 * {@link conversationLanguageOf}, which takes the workspace, so a workspace may carry an override one day; none is
 * read today.
 */

/** A language the project's texts are written in. */
export type ProjectLanguage = 'en' | 'de';

/** The owner's conversation language: `auto` = as he writes (today's behaviour), else a set language. */
export type ConversationLanguage = 'auto' | ProjectLanguage;

/** What a workspace without `language:` gets: English (owner, 2026-12-14: „default auf englisch"). */
export const DEFAULT_PROJECT_LANGUAGE: ProjectLanguage = 'en';

export const DEFAULT_CONVERSATION_LANGUAGE: ConversationLanguage = 'auto';

/** The app setting's key (Drey's plugin config, synced into the engine's `config.json`). */
export const CONVERSATION_LANGUAGE_KEY = 'conversation.language';

export const PROJECT_LANGUAGES: readonly ProjectLanguage[] = ['en', 'de'];

const NAMES: Readonly<Record<ProjectLanguage, string>> = { en: 'English', de: 'German' };

/** The language's English name, as a prompt names it. */
export function languageName(language: ProjectLanguage): string {
  return NAMES[language];
}

/**
 * D-244: the one rule for the language of a text addressed to the owner, stated once in a prompt (Pia's `## Languages`
 * block, the crew's language discipline): the language of his message wins (owner, 2026-12-22), and `otherwise` names
 * what holds without one. It follows a verb of writing.
 */
export function conversationLanguageRule(otherwise: string): string {
  return `in the language of the message of his you answer; where you answer none (a greeting, an event, the report of a run) or its language cannot be told (a single word, pasted code), in ${otherwise}`;
}

/** A value as a project language (`en`, `de`, or their English names, any case); null when it names none. */
export function projectLanguageOf(value: unknown): ProjectLanguage | null {
  if (typeof value !== 'string') {
    return null;
  }
  const word = value.trim().toLowerCase();
  return PROJECT_LANGUAGES.find((language) => language === word || NAMES[language].toLowerCase() === word) ?? null;
}

/** `language:` of a workspace file, kept as written (an explicit `en` too); a wrong value is a problem. */
export function readProjectLanguage(value: unknown, problems: string[]): { language?: ProjectLanguage } {
  if (value === undefined || value === null || value === '') {
    return {};
  }
  const language = projectLanguageOf(value);
  if (language === null) {
    problems.push(`"language: ${String(value)}" is not a language this workspace can use (en or de); English applies.`);
    return {};
  }
  return { language };
}

/** The key a Settings choice writes: English (the default) and '' remove it, so a workspace that never chose keeps none. */
export function projectLanguageKeyOf(choice: string): ProjectLanguage | undefined {
  const language = projectLanguageOf(choice);
  return language === null || language === DEFAULT_PROJECT_LANGUAGE ? undefined : language;
}

/** The app setting's value as a conversation language; anything else is `auto`. */
export function readConversationLanguage(value: unknown): ConversationLanguage {
  return value === 'auto' ? 'auto' : (projectLanguageOf(value) ?? DEFAULT_CONVERSATION_LANGUAGE);
}

/** What the resolver reads of a workspace: its `language:`; a later per-workspace conversation override would sit here. */
export interface LanguageWorkspace {
  readonly language?: ProjectLanguage;
}

/**
 * The conversation language that holds in a workspace: today always the owner's general preference. The seam for a
 * later per-workspace override (owner 2026-12-14): an optional key in the workspace format would be read here, and
 * a file without it keeps the preference, so no migration is needed. Not built.
 */
export function conversationLanguageOf(workspace: LanguageWorkspace | null, preference: ConversationLanguage): ConversationLanguage {
  void workspace;
  return preference;
}

/** The project language of a workspace: its key, else English; outside every workspace none. */
export function projectLanguageOfWorkspace(workspace: LanguageWorkspace | null): ProjectLanguage | null {
  return workspace === null ? null : (workspace.language ?? DEFAULT_PROJECT_LANGUAGE);
}

/** The two values a prompt states; `project` null = no project language (outside every workspace). */
export interface Languages {
  readonly conversation: ConversationLanguage;
  readonly project: ProjectLanguage | null;
}

/** Both languages for a workspace, the one function every prompt resolves them through. */
export function languagesOf(workspace: LanguageWorkspace | null, preference: ConversationLanguage): Languages {
  return { conversation: conversationLanguageOf(workspace, preference), project: projectLanguageOfWorkspace(workspace) };
}
