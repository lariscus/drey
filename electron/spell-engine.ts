/**
 * The checker itself: loads a Hunspell dictionary through `nspell` and
 * answers "which of these words are wrong" and "what would you suggest".
 * It owns everything that is expensive -- the parse (0.45 s for German),
 * the verdict memo, the compound splitter -- and nothing about the app's
 * configuration: a caller hands it a `DictionarySpec`, and a dictionary
 * stays cached while its spec stays equal (D-164).
 *
 * It runs inside the spell worker (`spell-worker.ts`) so the parse never
 * blocks the main process; `SpellcheckService` reaches it through the
 * `SpellEngine` port and does not know where it runs.
 */
import * as fsp from 'node:fs/promises';
import { compoundAcceptable, compoundSuggestions, editDistance } from '../shared/spellcheck';

/** Everything a dictionary is built from. Plain data: it crosses a thread. */
export interface DictionarySpec {
  readonly language: string;
  /** The `.aff` / `.dic` pair of a custom dictionary; absent for a bundled one. */
  readonly custom?: { readonly affPath: string; readonly dicPath: string };
  /** Newline list of the extra words this dictionary accepts. */
  readonly personal: string;
}

export interface DictionaryState {
  readonly loaded: boolean;
  readonly error?: string;
}

/** The checker as the service sees it -- in-process or behind a worker. */
export interface SpellEngine {
  /** Whether `spec`'s dictionary loads; `keep` caches it, else it is parsed and dropped. */
  state(spec: DictionarySpec, keep: boolean): Promise<DictionaryState>;
  /** The words the dictionary rejects; `null` when it is unavailable. */
  check(spec: DictionarySpec, words: readonly string[]): Promise<string[] | null>;
  suggest(spec: DictionarySpec, word: string): Promise<string[]>;
  /** Drops every cached dictionary. */
  drop(): Promise<void>;
  /** Resolves when all work started so far has settled (specs await it). */
  idle(): Promise<void>;
  dispose(): void;
}

// nspell ships no type declarations; the surface used here is small
// enough to describe locally rather than pull in a `@types` package.
interface NSpell {
  correct(word: string): boolean;
  suggest(word: string): string[];
  personal(dictionary: string): NSpell;
}
type NSpellFactory = (aff: Uint8Array | string, dic: Uint8Array | string) => NSpell;

/** How many suggestions the popup offers. More than a few is a wall of text. */
const MAX_SUGGESTIONS = 5;

/** A dictionary that could not be read is read again after this long. */
const RETRY_AFTER_MS = 30_000;

/** The memo clears once it holds this many words. */
const VERDICT_MEMO_LIMIT = 100_000;

interface LoadedDictionary {
  readonly spell: NSpell | null;
  readonly error?: string;
  /** Case-tolerant verdict memo (`word -> dictionary accepts it`). */
  readonly verdicts: Map<string, boolean>;
}

interface CacheEntry {
  readonly key: string;
  readonly dictionary: Promise<LoadedDictionary>;
  /** When the read failed; absent for one that loaded or still reads. */
  failedAt?: number;
}

export class InProcessSpellEngine implements SpellEngine {
  private readonly cache = new Map<string, CacheEntry>();
  private nspell: NSpellFactory | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  async state(spec: DictionarySpec, keep: boolean): Promise<DictionaryState> {
    // Whoever asks for the state gets a fresh try, not the last failure.
    if (this.cache.get(spec.language)?.failedAt !== undefined) {
      this.cache.delete(spec.language);
    }
    const dictionary = await (keep ? this.load(spec) : this.read(spec));
    return {
      loaded: dictionary.spell !== null,
      ...(dictionary.error ? { error: dictionary.error } : {}),
    };
  }

  async check(spec: DictionarySpec, words: readonly string[]): Promise<string[] | null> {
    const entry = await this.load(spec);
    if (!entry.spell) {
      return null;
    }
    return words.filter((word) => !this.accepts(entry, word));
  }

  async suggest(spec: DictionarySpec, word: string): Promise<string[]> {
    const entry = await this.load(spec);
    const spell = entry.spell;
    if (!spell || this.accepts(entry, word)) {
      return [];
    }
    const has = (w: string): boolean => this.accepts(entry, w);
    // nspell's suggest occasionally returns candidates it never checked
    // against the dictionary (ngram noise like "Krankeinbaus"), so plain
    // results pass the same acceptance filter as everything else.
    const plain = spell.suggest(word).filter(has).slice(0, MAX_SUGGESTIONS);
    if (plain.length >= MAX_SUGGESTIONS) {
      return plain;
    }
    // A rejected compound leaves the dictionary's own suggest empty; the
    // splitter rebuilds candidates from the half the dictionary can
    // advise on (shared/spellcheck.ts).
    const synthesized = compoundSuggestions((w) => spell.suggest(w), has, word);
    // Rank by edit distance: nspell's order is unreliable exactly where
    // the recombination kicks in.
    const merged = [...new Set([...plain, ...synthesized])];
    merged.sort((a, b) => editDistance(a, word) - editDistance(b, word));
    return merged.slice(0, MAX_SUGGESTIONS);
  }

  drop(): Promise<void> {
    this.cache.clear();
    return Promise.resolve();
  }

  idle(): Promise<void> {
    return Promise.all([...this.cache.values()].map((e) => e.dictionary)).then(() => undefined);
  }

  dispose(): void {
    this.cache.clear();
  }

  /**
   * The cached dictionary for `spec`; a changed spec replaces the entry, and
   * so does a failed read once {@link RETRY_AFTER_MS} have passed.
   */
  private load(spec: DictionarySpec): Promise<LoadedDictionary> {
    const key = JSON.stringify(spec);
    const cached = this.cache.get(spec.language);
    if (cached && cached.key === key && (cached.failedAt === undefined || this.now() - cached.failedAt < RETRY_AFTER_MS)) {
      return cached.dictionary;
    }
    const entry: CacheEntry = { key, dictionary: this.read(spec) };
    this.cache.set(spec.language, entry);
    void entry.dictionary.then((loaded) => {
      if (loaded.spell === null) {
        entry.failedAt = this.now();
      }
    });
    return entry.dictionary;
  }

  private async read(spec: DictionarySpec): Promise<LoadedDictionary> {
    try {
      const files = spec.custom
        ? await readPair(spec.custom.affPath, spec.custom.dicPath)
        : await loadBundled(spec.language);
      const spell = this.factory()(files.aff, files.dic);
      if (spec.personal !== '') {
        spell.personal(spec.personal);
      }
      return { spell, verdicts: new Map() };
    } catch (err) {
      return {
        spell: null,
        error: err instanceof Error ? err.message : String(err),
        verdicts: new Map(),
      };
    }
  }

  private factory(): NSpellFactory {
    this.nspell ??= require('nspell') as NSpellFactory;
    return this.nspell;
  }

  /**
   * Accepts `word`, tolerating a case mismatch and German compounds.
   * nspell does not evaluate the German dictionary's COMPOUND* rules, so
   * the splitter accepts "Testfall" as "Test" + "Fall".
   */
  private accepts(entry: LoadedDictionary, word: string): boolean {
    const spell = entry.spell;
    if (!spell) {
      return true;
    }
    const has = (w: string): boolean => {
      const cached = entry.verdicts.get(w);
      if (cached !== undefined) {
        return cached;
      }
      const verdict =
        spell.correct(w) || spell.correct(capitalize(w)) || spell.correct(w.toLowerCase());
      if (entry.verdicts.size >= VERDICT_MEMO_LIMIT) {
        entry.verdicts.clear();
      }
      entry.verdicts.set(w, verdict);
      return verdict;
    };
    return has(word) || compoundAcceptable(has, word);
  }
}

/** `dictionary-de` / `dictionary-en` are ESM-only; a dynamic `import()` reaches them from CommonJS. */
async function loadBundled(language: string): Promise<{ aff: Uint8Array; dic: Uint8Array }> {
  const specifier =
    language === 'en' ? 'dictionary-en' : language === 'de' ? 'dictionary-de' : null;
  if (!specifier) {
    throw new Error(`Unknown dictionary: ${language}`);
  }
  const module = (await import(specifier)) as { default: { aff: Uint8Array; dic: Uint8Array } };
  return module.default;
}

async function readPair(
  affPath: string,
  dicPath: string,
): Promise<{ aff: Uint8Array; dic: Uint8Array }> {
  const [aff, dic] = await Promise.all([fsp.readFile(affPath), fsp.readFile(dicPath)]);
  return { aff, dic };
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}
