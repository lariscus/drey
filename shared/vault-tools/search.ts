/**
 * `vault_search` (ADR-0071).
 *
 * `vault_search` is exact matching over the note files themselves — no
 * index of its own (a full-text index was decided against,
 * `specs/decisions.md`): words must all occur in one heading-delimited
 * section, hits in other forms of them come last, a regular expression matches line by line. Reading the files
 * is what gives every hit its line number, and what lets `path` narrow
 * the search to one note. Only a `tags` filter goes to the section index,
 * which owns the tag grammar.
 */
import { matchingLines, queryTerms, type LineMatcher } from '../note-search';
import { unquotedWords, Words, type FoundAs } from '../section-search';
import { unindexedNote, unreadNote } from '../swept-note-index';
import { raceSignal } from './write-context';
import { cleanPath, isUnder, ResolvedVaults, ToolScope, type ScopedVault } from './scope';
import { goneNotes, openGaps } from './search-gaps';
import { clip, describeQuery, heldNotes, searchByWords } from './search-words';
import { searchChats } from './search-chats';
import { isDescribedPath } from '../described-file';
import { isPdfPath } from '../pdf-text';
import { officePort } from './read-office';
import { pdfPort } from './read-pdf';
import { fail, McpToolResult, ok, plural, VaultToolDeps } from './types';
import { gatedSummary } from './gated-summary';
import { compileSearchPattern } from '../search-pattern';

const DEFAULT_MAX_RESULTS = 30;
const HARD_MAX_RESULTS = 100;
const MAX_CONTEXT_LINES = 5;
function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  return typeof raw === 'number' && Number.isFinite(raw)
    ? Math.min(max, Math.max(min, Math.floor(raw)))
    : fallback;
}

/**
 * The query over one tagged section, by the rules of a search without tags: all words in the section (heading
 * included), a regular expression line by line. The part before the first heading carries the file's name as
 * its heading, which is not text of the note.
 */
async function sectionMatches(
  path: string,
  hit: { readonly heading: string; readonly text: string },
  how: { readonly regex: RegExp; readonly matchLines: LineMatcher } | { readonly terms: readonly string[]; readonly caseSensitive: boolean; readonly forms: readonly string[] },
): Promise<FoundAs | null> {
  const heading = hit.heading === path.slice(path.lastIndexOf('/') + 1) ? '' : hit.heading;
  const section = `${heading}\n${hit.text}`;
  if ('regex' in how) {
    return (await how.matchLines(section, how.regex)).length > 0 ? 'typed' : null;
  }
  return new Words(how.terms, { caseSensitive: how.caseSensitive, wholeWord: false, forms: how.forms }).foundIn(() => section);
}

interface TaggedSection {
  readonly target: ScopedVault;
  readonly path: string;
  readonly hit: { readonly line: number; readonly heading: string; readonly snippet: string };
  readonly as: FoundAs;
}

/** The sections as text, up to the limit over all vaults: those with the words as asked, then those with another form of one. */
async function showSections(scope: ToolScope, sections: readonly TaggedSection[], labelled: boolean, limit: number): Promise<{ readonly blocks: readonly string[]; readonly shown: number }> {
  const blocks: string[] = [];
  let shown = 0;
  for (const kind of ['typed', 'form'] as const) {
    const before = shown;
    for (const { target, path, hit } of sections.filter(({ as }) => as === kind)) {
      if (shown >= limit) {
        break;
      }
      // Judged again before it is shown: the other vaults were searched since the first look.
      if ((await scope.readRefusal(target.id, path, false)) !== null) {
        continue;
      }
      await scope.discloseText(target.id, path);
      if (kind === 'form' && shown === before) {
        blocks.push('Other forms of the words:');
      }
      blocks.push(`${scope.label(target, path, labelled)}:${hit.line} — ${hit.heading}\n  ${clip(hit.snippet)}`);
      shown++;
    }
  }
  return { blocks, shown };
}

async function searchByTags(
  deps: VaultToolDeps,
  scope: ToolScope,
  resolved: ResolvedVaults,
  tags: string[],
  query: string,
  filter: RegExp | null,
  caseSensitive: boolean,
  folder: string,
  limit: number,
  gone: readonly string[],
  signal: AbortSignal | undefined,
): Promise<McpToolResult> {
  if (deps.getSearchProvider === undefined) {
    return fail('Error: searching by tag is not offered here: Drey Service has no tag index. Search by `query` alone.');
  }
  const provider = deps.getSearchProvider();
  if (provider === null) {
    return fail(
      'Error: searching by tag is not available. Search by `query` alone.',
    );
  }
  // The index narrows by the words; case and quoted phrases are then held here, as without tags.
  const terms = queryTerms(query);
  const how = filter === null ? { terms, caseSensitive, forms: unquotedWords(query) } : { regex: filter, matchLines: deps.matchLines ?? (async (text: string, regex: RegExp) => matchingLines(text, regex)) };
  const sections: TaggedSection[] = [];
  const gated: string[] = [];
  const missing: string[] = [...gone];
  for (const target of resolved.vaults) {
    // An answer before the first round would read as "no sections"; a closed vault is neither waited for nor named.
    const indexed = (scope.mayReadVault(target.id) ? provider.whenIndexed?.({ kind: 'vault', vaultId: target.id }) : undefined) ?? Promise.resolve([]);
    if ((await raceSignal(indexed, signal)).length > 0) {
      missing.push(unindexedNote(target.name));
    }
    const unread = scope.mayReadVault(target.id) ? ((await provider.unread?.({ kind: 'vault', vaultId: target.id })) ?? []) : [];
    const gaps = openGaps(scope, target.id, unread.map(({ path }) => path), folder);
    missing.push(...(gaps > 0 ? [unreadNote(target.name, gaps)] : []));
    const hits = await provider.search(
      { tags, text: filter === null ? terms.join(' ') : '', match: { forms: !caseSensitive } },
      { kind: 'vault', vaultId: target.id },
    );
    for (const hit of hits) {
      const path = hit.path.replace(/\\/g, '/');
      if (!isUnder(path, folder) || scope.isProtected(path, target.id)) {
        continue;
      }
      // req-817: a section of a folder the gate holds back is not shown.
      if (!scope.isReleased(target.id, path)) {
        continue;
      }
      if ((await scope.readRefusal(target.id, path, false)) !== null) {
        continue;
      }
      const as = await sectionMatches(path, hit, how);
      if (as !== null) {
        sections.push({ target, path, hit, as });
      }
    }
    // The closed folders are named whether or not something in them matches: that would tell the words.
    gated.push(...gatedSummary(scope, target, await heldNotes({ deps, scope, folder }, target), resolved.labelled));
  }
  const tail = gated.length === 0 ? [] : ['', '[searched allowed folders only]', ...gated];
  const total = sections.length;
  const { blocks, shown } = await showSections(scope, sections, resolved.labelled, limit);
  if (total === 0) {
    return ok([`No sections match ${describeQuery(query, tags, filter !== null)}.`, ...missing, ...tail].join('\n'));
  }
  return ok(
    [
      `${plural(total, 'section')} match ${describeQuery(query, tags, filter !== null)}${total > shown ? ` (first ${shown} shown)` : ''}:`,
      '',
      blocks.join('\n\n'),
      ...missing,
      ...tail,
    ].join('\n'),
  );
}

export async function vaultSearch(
  deps: VaultToolDeps,
  scope: ToolScope,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<McpToolResult> {
  const resolved = scope.many(args['vault']);
  if ('error' in resolved) {
    return fail([resolved.error, ...goneNotes(scope)].join('\n'));
  }
  // A named vault is there, or the call was refused above.
  const gone = typeof args['vault'] === 'string' && args['vault'] !== '' && args['vault'] !== 'all' ? [] : goneNotes(scope);
  const query = typeof args['query'] === 'string' ? args['query'].trim() : '';
  const tags = Array.isArray(args['tags'])
    ? (args['tags'] as unknown[])
        .filter((tag): tag is string => typeof tag === 'string')
        .map((tag) => tag.trim().replace(/^#/, ''))
        .filter((tag) => tag !== '')
    : [];
  if (query === '' && tags.length === 0) {
    return fail('Error: vault_search needs `query`, `tags`, or both.');
  }
  const caseSensitive = args['case_sensitive'] === true;
  const isRegex = args['regex'] === true && query !== '';
  let regex: RegExp | null = null;
  if (isRegex) {
    const pattern = compileSearchPattern(query, { caseSensitive });
    if (!pattern.ok) {
      return fail(
        `Error: \`query\` is not a valid regular expression (${pattern.error}) — correct it, or leave out \`regex\` to search for the words as they are.`,
      );
    }
    regex = pattern.regex;
  }
  const folder = cleanPath(args['path']);
  if (isDescribedPath(folder)) {
    const pdf = isPdfPath(folder);
    return fail(`Error: vault_search does not look inside a ${pdf ? 'PDF' : 'Word or Excel file'}${(pdf ? pdfPort(deps) : officePort(deps)) === null ? ', and here no tool reads one' : `. Read ${folder} with vault_read`}.`);
  }
  const limit = clampInt(args['max_results'], DEFAULT_MAX_RESULTS, 1, HARD_MAX_RESULTS);
  const context = clampInt(args['context_lines'], 0, 0, MAX_CONTEXT_LINES);

  if (args['chats'] === true) {
    if (query === '') {
      return fail('Error: earlier chats are searched by `query`, not by tag.');
    }
    return searchChats({ deps, scope, said: describeQuery(query, [], regex !== null), folder, limit, how: regex !== null ? { kind: 'regex', regex } : { kind: 'words', terms: queryTerms(query), caseSensitive } });
  }
  if (tags.length > 0) {
    return searchByTags(deps, scope, resolved, tags, query, regex, caseSensitive, folder, limit, gone, signal);
  }

  return searchByWords({ deps, scope, resolved, folder, limit, context, query, gone, how: regex !== null ? { kind: 'regex', regex } : { kind: 'words', terms: queryTerms(query), caseSensitive, forms: unquotedWords(query) } });
}
