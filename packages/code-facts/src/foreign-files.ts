import { isProductPlace } from './product-places';

/** Go and C#: their own compilers read them (`foreign-readers.ts`). Paths as in `tree-files.ts`. */

/** A language with a reader of its own; the name is that of its folder beside the program. */
export type ForeignLanguage = 'go' | 'csharp';
export const FOREIGN_LANGUAGES: readonly ForeignLanguage[] = ['go', 'csharp'];

const CODE: Readonly<Record<ForeignLanguage, RegExp>> = { go: /\.go$/, csharp: /\.cs$/ };
/** Says which files belong together and what they need. */
const PROJECT: Readonly<Record<ForeignLanguage, RegExp>> = { go: /(^|\/)go\.mod$/, csharp: /\.csproj$|(^|\/)Directory\.Build\.props$/ };
/** Tests by the customs of both, installed code, and what a build makes. */
const TESTS = /_test\.go$|(^|\/)(testdata|tests?|testing)\/|(^|\/)([^/]*[._-])?\w*Tests?(\.\w+)?\//;
const NOT_WRITTEN_HERE = /(^|\/)(vendor|obj|bin)\//;

/** The language a file is code of, tests included. */
export const foreignCode = (path: string): ForeignLanguage | null => FOREIGN_LANGUAGES.find((language) => CODE[language].test(path)) ?? null;

const isTaken = (path: string): boolean => isProductPlace(path) && !TESTS.test(path) && !NOT_WRITTEN_HERE.test(path);

/** A file of the product's own Go or C#. */
export const isForeignFile = (path: string): boolean => foreignCode(path) !== null && isTaken(path);

/** The language whose reader needs the file: its code, or what says how the code belongs together. */
export const foreignInput = (path: string): ForeignLanguage | null => (isTaken(path) ? (foreignCode(path) ?? FOREIGN_LANGUAGES.find((language) => PROJECT[language].test(path)) ?? null) : null);
