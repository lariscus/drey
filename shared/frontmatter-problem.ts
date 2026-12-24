import { isMap, parseDocument, visit, type Document } from 'yaml';
import { frontmatterBlock } from './frontmatter-end';

/**
 * Why a header cannot be read, for every writer that reads a file, changes it and writes it back whole: what was not
 * read would be written back as its defaults, so such a file is never replaced.
 */
export interface FrontmatterProblem {
  /** Counted from 1 in the file, the opening `---` included. */
  readonly line: number;
  /** YAML's own sentence. */
  readonly why: string;
}

/** The problem of a file's header; null when it reads, or when the file has none. A byte order mark is no part of it. */
export function frontmatterProblem(text: string): FrontmatterProblem | null {
  const bare = text.replace(/^\uFEFF/, '');
  const block = frontmatterBlock(bare);
  if (block !== null) {
    return headerProblem(block.yaml);
  }
  return /^---[ \t]*\r?\n/.test(bare) ? { line: 1, why: 'The header is not closed' } : null;
}

/** The problem of the lines between the two `---`; null when they are a map of keys, or empty. */
export function headerProblem(yaml: string): FrontmatterProblem | null {
  const doc = parseDocument(yaml, { logLevel: 'silent' });
  const error = doc.errors[0];
  if (error !== undefined) {
    return { line: (error.linePos?.[0].line ?? 1) + 1, why: error.message.split('\n')[0]!.replace(/ at line \d+, column \d+:?$/, '') };
  }
  if (doc.contents !== null && !isMap(doc.contents)) {
    return { line: 2, why: 'The header is no map of keys' };
  }
  return aliasProblem(doc, yaml);
}

/** An alias (`*name`) of nothing: YAML takes it for an error only when the value is asked for. */
function aliasProblem(doc: Document, yaml: string): FrontmatterProblem | null {
  let problem: FrontmatterProblem | null = null;
  visit(doc, {
    Alias: (_key, node) => {
      if (node.resolve(doc) !== undefined) {
        return undefined;
      }
      problem = { line: yaml.slice(0, node.range?.[0] ?? 0).split('\n').length + 1, why: `Unresolved alias "*${node.source}"` };
      return visit.BREAK;
    },
  });
  return problem;
}

/** The problem in one phrase, `line 3 (Nested mappings are not allowed …)`. */
export const problemText = ({ line, why }: FrontmatterProblem): string => `line ${line} (${why})`;

/** The refusal of a save over `file`; null when its header reads. */
export function unreadableHeader(file: string, text: string): string | null {
  const problem = frontmatterProblem(text);
  return problem === null ? null : `${file} cannot be read: ${problemText(problem)}. Nothing was changed. Fix the file first.`;
}

/**
 * The header's values with every number as the text it is written as (`1.10`, `0010`), and with `all` every `true` and
 * `false` too: a title or a name is text, whatever YAML takes it for.
 */
export function valuesAsWritten(doc: Document, which: 'numbers' | 'all' = 'all'): unknown {
  const copy = doc.clone();
  visit(copy, {
    Scalar: (_key, node) => {
      if (node.source !== undefined && (typeof node.value === 'number' || (which === 'all' && typeof node.value === 'boolean'))) {
        node.value = node.source;
      }
    },
  });
  return copy.toJS();
}
