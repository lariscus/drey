/**
 * The reader of code: starts its program for one commit and says what changed between two. The program itself is
 * `run-code-facts.ts`; nothing here loads the compiler.
 */
export { BATCH_FORMAT, readBatch } from './batch-reader';
export type * from './change';
export { codeFactsIn, type CodeFactsFiles } from './code-facts-files';
export { CodeFactsProgram, type ReadingStart, type TreeListing } from './code-facts-program';
export { compareTrees, type GitChange, type Rename } from './compare';
export { FACTS_FORMAT } from './facts';
export type * from './facts';
export { changeFactsOf } from './facts-for-change';
export { readOnlyGit } from './read-only-git';
export { isBesideProduct, isProductFile } from './tree-files';
export { ReadingFailed, type ReadingGap } from './reading-failed';
