import type { DiffTab, DocumentTab, FileTab, LayoutTab } from './view-layout';

/**
 * The three forms of a tab in a description (req-745), read and told apart. A tab with `kind` or `path` is a plugin
 * document's, one with `file` a vault file's, one with `diff` a diff's
 * (reserved). Each form takes its own keys and no other; a tab of mixed forms
 * is refused by the key that does not belong.
 */

const DOCUMENT_KEYS: readonly string[] = ['kind', 'path'];
const FILE_KEYS: readonly string[] = ['file'];
const DIFF_KEYS: readonly string[] = ['diff'];
const DIFF_TARGET_KEYS: readonly string[] = ['repo', 'ref'];

export function isFileTab(tab: LayoutTab): tab is FileTab {
  return 'file' in tab;
}

export function isDiffTab(tab: LayoutTab): tab is DiffTab {
  return 'diff' in tab;
}

export function isDocumentTab(tab: LayoutTab): tab is DocumentTab {
  return 'kind' in tab;
}

/** What makes two tabs the same tab, and what a log line names a tab by. */
export function tabName(tab: LayoutTab): string {
  if (isFileTab(tab)) {
    return `file ${tab.file}`;
  }
  if (isDiffTab(tab)) {
    return `diff ${tab.diff.repo} ${tab.diff.ref}`;
  }
  return `${tab.kind} ${tab.path}`;
}

/** Reads `value` as a tab; undefined, and a problem pushed, when it is none of the three forms. */
export function readTab(value: unknown, where: string, problems: string[]): LayoutTab | undefined {
  if (!isRecord(value)) {
    problems.push(`${where} is not an object`);
    return undefined;
  }
  const form = 'kind' in value || 'path' in value ? DOCUMENT_KEYS : 'file' in value ? FILE_KEYS : 'diff' in value ? DIFF_KEYS : DOCUMENT_KEYS;
  const stray = Object.keys(value).find((key) => !form.includes(key));
  if (stray !== undefined) {
    problems.push(`${where}: "${stray}" is not a key this build understands`);
    return undefined;
  }
  if (form === FILE_KEYS) {
    return fileTab(value['file'], where, problems);
  }
  if (form === DIFF_KEYS) {
    return diffTab(value['diff'], where, problems);
  }
  const { kind, path } = value;
  if (!filled(kind) || !filled(path)) {
    problems.push(`${where} is not a tab: a document's kind and its key, two non-empty strings`);
    return undefined;
  }
  return { kind, path };
}

function fileTab(file: unknown, where: string, problems: string[]): FileTab | undefined {
  if (!filled(file)) {
    problems.push(`${where}.file is not a file's path`);
    return undefined;
  }
  return { file };
}

function diffTab(diff: unknown, where: string, problems: string[]): DiffTab | undefined {
  if (!isRecord(diff) || Object.keys(diff).some((key) => !DIFF_TARGET_KEYS.includes(key)) || !filled(diff['repo']) || !filled(diff['ref'])) {
    problems.push(`${where}.diff is not a repository and a ref, two non-empty strings`);
    return undefined;
  }
  return { diff: { repo: diff['repo'], ref: diff['ref'] } };
}

function filled(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
