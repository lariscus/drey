/**
 * The word lists of the C# tokenizer (`tokenizer.ts`). Lexical only: a word is looked up, never resolved.
 * The lists are the language's reserved and the common contextual keywords; a contextual one that a program
 * also uses as a name (`record`, `file`, `init`, `with`, `and`, `or`, `not`, `scoped`) is coloured as a
 * keyword anyway -- the heuristics are documented in `csharp-language.ts` and may be wrong.
 */

const words = (list: string): ReadonlySet<string> => new Set(list.split(/\s+/).filter((w) => w !== ''));

/** Flow of control: its own colour in the code palette. */
export const CONTROL_KEYWORDS = words(
  'if else for foreach while do return await switch case break continue throw try catch finally yield goto',
);

/** Built-in type names: coloured as a built-in type. */
export const BUILTIN_TYPES = words(
  'bool byte sbyte char decimal double float int uint long ulong short ushort object string void nint nuint dynamic',
);

/** `true`, `false`, `null`: the constants. */
export const ATOMS = words('true false null');

/** `this`, `base`. */
export const SELF_KEYWORDS = words('this base');

/** Keywords that can start a member declaration before its type: what a declaration may be preceded by. */
export const MODIFIERS = words(
  `public private protected internal static readonly sealed abstract virtual override async partial const unsafe
   extern volatile required file ref out in params scoped implicit explicit`,
);

/** Every other keyword. */
export const PLAIN_KEYWORDS = words(
  `as base checked class delegate enum event fixed interface is lock namespace new operator sizeof stackalloc
   struct typeof unchecked using var default record get set init add remove global where when with not and or
   nameof`,
);

/** Words after which a capitalised name followed by a name is NOT a `Type name` declaration. */
export const NOT_A_DECLARED_NAME = words('in is as and or not when where with switch to into by on equals ascending descending');

export const isKeyword = (word: string): boolean =>
  CONTROL_KEYWORDS.has(word) || BUILTIN_TYPES.has(word) || ATOMS.has(word) || SELF_KEYWORDS.has(word) || MODIFIERS.has(word) || PLAIN_KEYWORDS.has(word);

/** `IClock`, `ILoanStore`: `I` and an upper-case letter. */
export const looksLikeInterface = (name: string): boolean => /^I[A-Z]/.test(name);

/** `_store`: an underscore and a name. */
export const looksLikeField = (name: string): boolean => /^_[A-Za-z0-9_]+$/.test(name);

/** The list of a generic's arguments from the `<` on, on this line: names, dots, commas, `?`, `[]`, nested `<>`. */
export const GENERIC_LIST = /^<[A-Za-z_][\w.,?\s<>[\]]*>/;
