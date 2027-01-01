import path from 'node:path';
import { readCSharp } from './csharp-reader';
import { own, type NotSought, type TreeFacts } from './facts';
import type { ForeignAnswer } from './foreign-answer';
import { FOREIGN_LANGUAGES, foreignInput, isForeignFile, type ForeignLanguage } from './foreign-files';
import { readGo } from './go-reader';
import type { SourceTree } from './tree-facts';

/**
 * The readers of Go and C#: the compilers' own libraries as WebAssembly, run inside this locked-down process. They get the
 * texts of the commit and nothing else. They parse and check types; nothing of the project is built, loaded or run.
 */
const READERS: Readonly<Record<ForeignLanguage, { readonly name: string; readonly read: (folder: string, texts: ReadonlyMap<string, string>) => Promise<ForeignAnswer> }>> = {
  go: { name: 'Go', read: readGo },
  csharp: { name: 'C#', read: readCSharp },
};
const NOT_SOUGHT: readonly NotSought[] = ['abilities', 'channels', 'hiddenCalls', 'listening', 'packages'];
const NOTHING: ForeignAnswer = { declarations: {}, places: {}, users: {}, edges: {}, calls: {}, broken: [], skipped: [], lost: [], unsure: {} };

const linesIn = (text: string): number => text.split('\n').length - (text.endsWith('\n') || text === '' ? 1 : 0);

function joined(facts: TreeFacts, answer: ForeignAnswer, { name, texts, ids }: Pick<SourceTree, 'texts' | 'ids'> & { readonly name: string }): TreeFacts {
  const files = [...texts.keys()].filter(isForeignFile).sort();
  const calls = [...new Set([...Object.keys(facts.gaps.calls), ...Object.keys(answer.unsure)])];
  return {
    ...facts,
    files: { ...facts.files, ...Object.fromEntries(files.map((file) => [file, ids.get(file) ?? ''])) },
    lines: { ...facts.lines, ...Object.fromEntries(files.map((file) => [file, linesIn(texts.get(file)!)])) },
    declarations: { ...facts.declarations, ...answer.declarations },
    places: { ...facts.places, ...answer.places },
    users: { ...facts.users, ...answer.users },
    edges: { ...facts.edges, ...answer.edges },
    calls: { ...facts.calls, ...answer.calls },
    gaps: {
      ...facts.gaps,
      files: [...facts.gaps.files, ...answer.broken, ...answer.skipped].sort(),
      imports: [...facts.gaps.imports, ...answer.lost],
      calls: Object.fromEntries(calls.map((member) => [member, [...(own(facts.gaps.calls, member) ?? []), ...(own(answer.unsure, member) ?? [])]])),
      notSought: { ...facts.gaps.notSought, [name]: NOT_SOUGHT },
    },
  };
}

/**
 * Adds what the Go and the C# of the tree say; `folder` has the readers. Where one breaks off, its files are named as not
 * read, so that the rest of the project keeps its picture. Without a rest the whole reading fails.
 */
export async function withForeign(facts: TreeFacts, folder: string, { texts, ids }: SourceTree): Promise<TreeFacts> {
  const started = performance.now();
  let all = facts;
  let failure: unknown = null;
  for (const language of FOREIGN_LANGUAGES) {
    const taken = new Map([...texts].filter(([file]) => foreignInput(file) === language));
    const files = [...taken.keys()].filter(isForeignFile);
    if (files.length > 0) {
      const { name, read } = READERS[language];
      const answer = await read(path.join(folder, language), taken).catch((error: unknown) => {
        failure = error;
        return { ...NOTHING, broken: files };
      });
      all = joined(all, answer, { name, texts: taken, ids });
    }
  }
  if (failure !== null && Object.keys(all.declarations).length === 0) {
    throw failure;
  }
  return all === facts ? facts : { ...all, cost: { ms: facts.cost.ms + Math.round(performance.now() - started), mb: Math.round(process.memoryUsage().rss / 1e6) } };
}
