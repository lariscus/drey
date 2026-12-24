/**
 * The spellchecker as the rest of the main process sees it: settings in,
 * verdicts out. Lives in the main process because the Hunspell dictionaries
 * are files on disk (the renderer has no filesystem access, ADR-0001).
 *
 * The expensive part -- parsing a dictionary (0.45 s for German) and
 * checking against it -- is a `SpellEngine` (`spell-engine.ts`) that runs
 * in a worker thread (`worker-spell-engine.ts`, D-164), so a parse never
 * blocks the main process. This class only turns the configuration into a
 * `DictionarySpec` and keeps the contract: a broken checker yields "no
 * issues" rather than an exception, because it must never break typing.
 */
import { BUNDLED_DICTIONARIES } from '../shared/app-config';
import { SpellCheckResult, SpellLanguage } from '../shared/ipc-api';
import { personalDictionaryFor } from '../shared/spellcheck';
import { AppConfigStore } from './app-config';
import type { DictionarySpec, SpellEngine } from './spell-engine';

export class SpellcheckService {
  constructor(
    private readonly config: AppConfigStore,
    private readonly engine: SpellEngine,
  ) {}

  /** Bundled + custom dictionaries, with their load state (Settings pane). */
  async listLanguages(): Promise<SpellLanguage[]> {
    const settings = this.config.get().spellcheck;
    const entries = [
      ...BUNDLED_DICTIONARIES.map((b) => ({ id: b.id, label: b.label, builtin: true })),
      ...settings.dictionaries.map((c) => ({ id: c.id, label: c.label, builtin: false })),
    ];
    const out: SpellLanguage[] = [];
    for (const entry of entries) {
      // Only the active language earns a cache entry: the German
      // dictionary alone is tens of MB.
      const state = await this.engine.state(this.specFor(entry.id), entry.id === settings.language);
      out.push({ ...entry, loaded: state.loaded, ...(state.error ? { error: state.error } : {}) });
    }
    return out;
  }

  /**
   * The words of `words` the given dictionary rejects. `language` selects
   * the dictionary explicitly (per-paragraph auto-detect);
   * otherwise the configured one. Carries no suggestions -- those are
   * computed on demand in `suggest`. Empty when spellcheck is off; empty
   * and `unavailable` when the dictionary cannot be read. Never throws.
   */
  async check(words: readonly string[], language?: string): Promise<SpellCheckResult> {
    const settings = this.config.get().spellcheck;
    if (!settings.enabled || words.length === 0) {
      return { language: settings.enabled ? settings.language : '', misspelled: [] };
    }
    const id = this.resolveLanguage(language);
    const misspelled = await this.engine.check(this.specFor(id), words);
    return misspelled === null ? { language: id, misspelled: [], unavailable: true } : { language: id, misspelled };
  }

  /**
   * Suggestions for one misspelled word, fetched when its popup opens
   * (suggest costs tens of ms). `[]` for a word accepted by now or when
   * the dictionary is unavailable.
   */
  suggest(word: string, language?: string): Promise<string[]> {
    if (!this.config.get().spellcheck.enabled) {
      return Promise.resolve([]);
    }
    return this.engine.suggest(this.specFor(this.resolveLanguage(language)), word);
  }

  /** Whether `language` names a bundled or custom dictionary. */
  isKnownLanguage(language?: string): language is string {
    if (language === undefined) {
      return false;
    }
    return (
      BUNDLED_DICTIONARIES.some((entry) => entry.id === language) ||
      this.config.get().spellcheck.dictionaries.some((entry) => entry.id === language)
    );
  }

  /** Drops the loaded dictionaries; called when the spellcheck settings changed. */
  invalidate(): void {
    void this.engine.drop();
  }

  /** Resolves when the checker's background work has settled (specs). */
  idle(): Promise<void> {
    return this.engine.idle();
  }

  dispose(): void {
    this.engine.dispose();
  }

  private resolveLanguage(language?: string): string {
    return this.isKnownLanguage(language) ? language : this.config.get().spellcheck.language;
  }

  private specFor(language: string): DictionarySpec {
    const settings = this.config.get().spellcheck;
    const custom = settings.dictionaries.find((entry) => entry.id === language);
    return {
      language,
      ...(custom ? { custom: { affPath: custom.affPath, dicPath: custom.dicPath } } : {}),
      personal: personalDictionaryFor(settings, language),
    };
  }
}
