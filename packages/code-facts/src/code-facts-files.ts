import path from 'node:path';

/** The program and the folders its own code lies in. */
export interface CodeFactsFiles {
  readonly script: string;
  /** The folder of the TypeScript that ships with the program; none of a project is ever loaded. */
  readonly typescript: string;
  /** Further folders the program may read: where its libraries lie when it is not one file. */
  readonly reads: readonly string[];
}

/** The built program as it is shipped: one folder with `code-facts.js` and `typescript/`. */
export const codeFactsIn = (folder: string): CodeFactsFiles => ({ script: path.join(folder, 'code-facts.js'), typescript: path.join(folder, 'typescript'), reads: [] });
