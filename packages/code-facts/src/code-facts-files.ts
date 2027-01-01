import { existsSync } from 'node:fs';
import path from 'node:path';
import { FOREIGN_LANGUAGES, type ForeignLanguage } from './foreign-files';

/** The program and the folders its own code lies in. */
export interface CodeFactsFiles {
  readonly script: string;
  /** The folder of the TypeScript that ships with the program; none of a project is ever loaded. */
  readonly typescript: string;
  /** Further folders the program may read: where its libraries lie when it is not one file. */
  readonly reads: readonly string[];
  /** The folder with the readers of Go and C#, each in one by the name of its language. Without it, or without one of them, such code is named as not read. */
  readonly readers?: string;
}

/** The languages besides TypeScript and JavaScript there is a reader for. */
export const languagesOf = ({ readers }: CodeFactsFiles): readonly ForeignLanguage[] => (readers === undefined ? [] : FOREIGN_LANGUAGES.filter((language) => existsSync(path.join(readers, language))));

/** The built program as it is shipped: one folder with `code-facts.js`, `typescript/`, and `go/` and `csharp/` where they were built. */
export const codeFactsIn = (folder: string): CodeFactsFiles => ({ script: path.join(folder, 'code-facts.js'), typescript: path.join(folder, 'typescript'), reads: [], readers: folder });
