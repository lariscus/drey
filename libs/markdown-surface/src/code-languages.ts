import { LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { csharpDescription } from './csharp-language';

/**
 * The languages every code surface resolves a file name or a fence word against: `@codemirror/language-data`'s
 * catalogue with Drey's own C# in front, so it is found first (`LanguageDescription.matchFilename` and
 * `matchLanguageName` take the first match). One list for a code tab, a fenced block in a note, a markdown-it
 * render, `ui.highlightCode` and the phone surface.
 */
/**
 * XML by another name (req-999): XAML and the .NET project files are XML that
 * `@codemirror/language-data` does not list, so a ticket's `MainWindow.xaml` would show as plain text.
 */
const xmlDialects = LanguageDescription.of({
  name: 'XAML',
  alias: ['axaml', 'msbuild'],
  extensions: ['xaml', 'axaml', 'csproj', 'fsproj', 'vbproj', 'vcxproj', 'props', 'targets', 'resx', 'nuspec'],
  load: () => import('@codemirror/lang-xml').then((m) => m.xml()),
});

export const codeLanguages: readonly LanguageDescription[] = [csharpDescription, ...languages, xmlDialects];
