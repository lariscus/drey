import { CodeCheck } from './check-code';
import type { CheckedChange, Standing } from './checked-change';
import type { CodeReading } from './code-facts';
import { comparePage } from './compare-pages';
import { isRefused, type Finding } from './findings';
import type { PlannedChange } from './planned-change';
import { isUnread, weavePage, type ReadPage } from './weave';

const NO_FACTS = { names: [], decisions: [], leftOut: [] };

/**
 * Compares a planned change with the facts of the code and with the pages as they read now. It changes neither.
 * Without facts every line is `unchecked`, never right.
 */
export function checkChange(change: PlannedChange, code: CodeReading, pageOf: ReadPage): CheckedChange {
  const codeUnread = 'unread' in code ? code.unread : null;
  const check = new CodeCheck(change, 'unread' in code ? NO_FACTS : code);
  const found = codeUnread === null ? check.findings(pageOf) : [];
  const pages = pagesOf(change, pageOf);
  const standing = (line: number, isKnown = true): Standing => {
    const kinds = found.filter((finding) => finding.line === line);
    const has = (test: (finding: Finding) => boolean): boolean => kinds.some(test);
    if (codeUnread !== null || !isKnown || has(({ kind }) => kind === 'not_checked')) {
      return 'unchecked';
    }
    return has(({ weight }) => weight === 'contradicts') ? 'contradicts' : has(({ weight }) => weight === 'not_found') ? 'not_found' : 'agrees';
  };
  const checked = <T extends { readonly line: number }>(items: readonly T[]): readonly (T & { readonly standing: Standing })[] => items.map((item) => ({ ...item, standing: standing(item.line) }));
  return {
    change,
    newComponents: checked(change.newComponents),
    newMembers: checked(change.newMembers),
    edges: checked(change.edges),
    changed: checked(change.changed),
    gone: checked(change.gone),
    decisions: change.decisions.map((one) => ({ ...one, standing: standing(one.line, one.stance !== 'new'), path: check.decision(one.id)?.path ?? null })),
    affected: check.affected(),
    usersUnknown: check.usersUnknown(),
    pages: pages.pages,
    pagesNotCompared: pages.notCompared,
    codeUnread,
    leftOut: 'unread' in code ? [] : code.leftOut,
    findings: [...change.findings, ...found, ...pages.findings].sort((a, b) => a.line - b.line),
  };
}

function pagesOf(change: PlannedChange, pageOf: ReadPage): Pick<CheckedChange, 'pages' | 'findings'> & { readonly notCompared: readonly string[] } {
  const paths = [...new Set(change.pages.map(({ page }) => page))];
  if (isRefused(change.findings)) {
    return { pages: [], findings: [], notCompared: paths };
  }
  const results = paths.map((path) => {
    const now = pageOf(path);
    const woven = weavePage(change.pages.filter(({ page }) => page === path), now, now);
    return { path, findings: woven.woven ? [] : woven.findings, page: woven.woven && !isUnread(now) ? comparePage(path, now, woven.result) : null };
  });
  return {
    pages: results.flatMap(({ page }) => (page === null ? [] : [page])),
    findings: results.flatMap(({ findings }) => findings),
    notCompared: results.filter(({ page }) => page === null).map(({ path }) => path),
  };
}
