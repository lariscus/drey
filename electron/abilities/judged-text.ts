/**
 * A text of an ability on its way to a model (ADR-0204): the read point judges the files it holds something of, for this
 * reader. A closed one holds the whole text back; the marks say what the text does to the chat that gets it.
 */
import type { AbilityFile, AbilityText } from '../../shared/plugin-api';
import { pathsIn, placesNamed, withForeignSources, type NamedVault } from '../../shared/vault-tools';

type Verdict = { readonly closed: string | null; readonly private: boolean; readonly foreign?: string };

export interface TextJudge {
  /** The one read point (`ctx.vault.judgeRead`). */
  readonly judge: (path: string, opts: { readonly vaultId: string; readonly mayReadPrivate: boolean; readonly of?: 'name' | 'folder' | 'guess' }) => Promise<Verdict>;
  /** The vaults a path may lie in where nobody says it. */
  readonly vaults: () => readonly NamedVault[];
}

export interface JudgedText {
  /** The text, or in its place why it is held back. */
  readonly text: string;
  readonly closed: boolean;
  readonly private: boolean;
  readonly foreign: readonly string[];
  readonly files: readonly AbilityFile[];
}

const HELD_BACK = 'Error: this holds something private, and the model of this chat may not read that. Nothing of it is shown.';

/** `files` absent: whatever in the text reads like a path is judged, for nobody said what it holds. */
export type UnjudgedText = Omit<AbilityText, 'files'> & Partial<Pick<AbilityText, 'files'>>;

export async function judgedText(deps: TextJudge, said: UnjudgedText, mayReadPrivate: boolean): Promise<JudgedText> {
  const named = Array.isArray(said.files) ? said.files : null;
  const places = named ?? pathsIn(said.text).flatMap((path) => placesNamed(path, deps.vaults())).map((place) => ({ ...place, of: 'guess' as const }));
  const verdicts = await Promise.all(places.map(({ path, vaultId, of }) => deps.judge(path, { vaultId, mayReadPrivate, ...(of === undefined ? {} : { of }) })));
  const own = said.private === true;
  const refusal = own && !mayReadPrivate ? HELD_BACK : (verdicts.find(({ closed }) => closed !== null)?.closed ?? null);
  if (refusal !== null) {
    return { text: refusal, closed: true, private: false, foreign: [], files: [] };
  }
  return {
    text: said.text,
    closed: false,
    private: own || verdicts.some((verdict) => verdict.private),
    foreign: withForeignSources([], [...(said.foreign ?? []), ...verdicts.flatMap(({ foreign }) => (foreign === undefined ? [] : [foreign]))]),
    files: named ?? [],
  };
}
