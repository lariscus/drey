import { LanguageDescription, LanguageSupport, StreamLanguage, type StreamParser } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { codeTags } from './code-tags';
import { blankLine, token } from './csharp/tokenizer';
import { copyState, startState, type CsState } from './csharp/state';

/**
 * C# without a grammar package (req-976). `@codemirror/language-data` ships only the legacy
 * stream tokenizer for C#, which tells keywords, strings, numbers, comments and built-in types apart and leaves
 * every name plain. This one is a small own `StreamLanguage` that also names the names -- by their spelling and
 * their neighbours on the line, never by what they refer to. There is no language server and no parse of the
 * program: **every rule below is a heuristic and can be wrong**, and a wrong guess only costs a colour.
 *
 * What it recognises:
 *
 * - keywords, control keywords (`if else for foreach while do return await switch case break continue throw try
 *   catch finally yield goto`), the built-in types, `true` / `false` / `null`, `this` / `base`;
 * - `//` and `/* *\/` comments, `///` and `/** *\/` doc comments, `#region` and the other preprocessor lines;
 * - plain, verbatim (`@"..."`), interpolated (`$"..."`, `$@"..."`, `@$"..."` with their holes and a hole's format
 *   specifier) and raw (`"""..."""`) strings, characters, numbers with their suffixes;
 * - an attribute's name in `[...]` where a declaration may start (and, after `(` or `,`, where `[Name] type`
 *   follows);
 * - a type: the name after `class` / `struct` / `record` / `enum`, after `new`, `is`, `as`, in a type's base list
 *   after the `:` of its header, inside a generic list `Name<...>` (a `<` right after a type or method name whose
 *   list closes on the line), a capitalised name followed by a name (`Loan loan`);
 * - an interface: `I` and a capital letter (`IClock`), and the name after `interface`;
 * - a method: a name directly before `(` (or `<...>(`), and after a `.`; a property: a name after `.` that is not
 *   called; a field: `_name`; a namespace: the names after `namespace` / `using` and the qualifying part of a
 *   qualified type name (`System.Text.Builder`: `System` and `Text`);
 * - a parameter: the name after a type in the parameter list of a method or constructor declaration (a name
 *   before `(` that follows a modifier, a type or `>` / `]`), and every later use of that name until the
 *   declaration's body ends. Lambda parameters are not recognised: a name before `=>` stays plain.
 *
 * Known misfires: a contextual keyword used as a name (`record`, `file`, `init`, `with`, `and`, `or`, `not`,
 * `scoped`, `get`, `set`) reads as a keyword; a capitalised name followed by a name is a type even when it is a
 * property (`Foo bar` across a `;`-less line); a method whose declaration starts with an attribute on the same
 * line, or a constructor with no modifier, is not seen as a declaration, so its parameters stay plain; a local with
 * a parameter's name colours as the parameter; `a<b>c` with no spaces reads as a generic list; a capitalised
 * receiver (`Console.WriteLine`, `Items.Add`) stays plain; the `:` of a ternary or a `case` is never a base list
 * (only a type header opens one); a string hole that spans lines ends with its line; `$$"""` raw strings have no
 * holes; and a name after `.` is always a property or a method, so `this._field` colours as a property.
 */
const csharpParser: StreamParser<CsState> = {
  name: 'csharp',
  startState,
  copyState,
  token,
  blankLine,
  languageData: {
    commentTokens: { line: '//', block: { open: '/*', close: '*/' } },
    closeBrackets: { brackets: ['(', '[', '{', '"'] },
  },
  tokenTable: {
    keyword: t.keyword,
    controlKeyword: t.controlKeyword,
    builtinType: t.standard(t.typeName),
    atom: t.atom,
    self: t.self,
    string: t.string,
    character: t.character,
    number: t.number,
    comment: t.lineComment,
    docComment: t.docComment,
    typeName: t.typeName,
    interfaceName: codeTags.interface,
    method: t.function(t.variableName),
    propertyName: t.propertyName,
    field: codeTags.field,
    parameter: codeTags.parameter,
    namespace: t.namespace,
    attrName: codeTags.attribute,
    operator: t.operator,
    punctuation: t.punctuation,
    meta: t.processingInstruction,
    variableName: t.variableName,
  },
};

export const csharpLanguage = StreamLanguage.define(csharpParser);

/** C# for `.cs` / `.csx` files and for fences tagged `csharp`, `cs`, `c#`; listed before `@codemirror/language-data`'s. */
export const csharpDescription = LanguageDescription.of({
  name: 'C#',
  alias: ['csharp', 'cs', 'c#'],
  extensions: ['cs', 'csx'],
  load: () => Promise.resolve(new LanguageSupport(csharpLanguage)),
});
