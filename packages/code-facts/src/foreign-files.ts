import { isProductPlace } from './product-places';

/** Go and C#: their own compilers read them (`foreign-readers.ts`). Paths as in `tree-files.ts`. */

/** A language with a reader of its own; the name is that of its folder beside the program. */
export type ForeignLanguage = 'go' | 'csharp';
export const FOREIGN_LANGUAGES: readonly ForeignLanguage[] = ['go', 'csharp'];

const CODE: Readonly<Record<ForeignLanguage, RegExp>> = { go: /\.go$/, csharp: /\.cs$/ };
/** Says which files belong together and what they need. */
const PROJECT: Readonly<Record<ForeignLanguage, RegExp>> = { go: /(^|\/)go\.mod$/, csharp: /\.csproj$|(^|\/)Directory\.Build\.props$/ };
/** Some systems tell `a.CS` from `a.cs`, and a reader takes only the second. */
const CODE_IN_ANY_CASE = /\.(go|cs)$/i;
/** Tests by the customs of both: `Shop.Tests/`, `UnitTest/`. `AbTest/` is none. */
const TESTS = /_test\.go$|(^|\/)(testdata|tests?)\/|(^|\/)([^/]*[._-])?(\w*Tests|(Unit|Integration|Functional|System|Acceptance)?Test)(\.\w+)?\//;
const INSTALLED = /(^|\/)vendor\//;
/** What a build of C# makes; in Go such a folder is one like any other. */
const BUILT = /(^|\/)(obj|bin)\/.*\.(cs|csproj|props)$/;

/** The language a file is code of, tests included. */
export const foreignCode = (path: string): ForeignLanguage | null => FOREIGN_LANGUAGES.find((language) => CODE[language].test(path)) ?? null;

const isTaken = (path: string): boolean => isProductPlace(path) && !TESTS.test(path) && !INSTALLED.test(path) && !BUILT.test(path);

/** A file of the product's own Go or C#. */
export const isForeignFile = (path: string): boolean => foreignCode(path) !== null && isTaken(path);

/** Go or C# that is neither a test nor installed, and not read all the same, by its name or its place. */
export const isForeignLeftOut = (path: string): boolean => CODE_IN_ANY_CASE.test(path) && !isForeignFile(path) && !TESTS.test(path) && !INSTALLED.test(path);

/** The language whose reader needs the file: its code, or what says how the code belongs together. */
export const foreignInput = (path: string): ForeignLanguage | null => (isTaken(path) ? (foreignCode(path) ?? FOREIGN_LANGUAGES.find((language) => PROJECT[language].test(path)) ?? null) : null);
