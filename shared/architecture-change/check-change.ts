import { askFindings } from './check-asks';
import { CodeCheck } from './check-code';
import type { CheckedChange, Standing } from './checked-change';
import type { CodeReading } from './code-facts';
import { comparePage } from './compare-pages';
import { isRefused, type Finding, type FindingKind } from './findings';
import type { PlannedChange } from './planned-change';
import { isUnread, weavePages, type ReadPage } from './weave';

/** The facts do not hold what it would take to say more. */
const OPEN: readonly FindingKind[] = ['not_checked', 'member_open', 'not_all_read', 'edge_known', 'decision_not_accepted', 'sentence_not_looked_up'];
const NO_FACTS = { names: [], decisions: [], leftOut: [] };

/**
 * Compares a planned change with the facts of the code and with the pages as they read now. It changes neither.
 * Without facts every line about the code is `unchecked`, never right. `allPages` names every architecture page of the
 * project: without them nobody can say that a sentence is missing.
 */
export function checkChange(change: PlannedChange, code: CodeReading, pageOf: ReadPage, allPages: readonly string[] | null = null): CheckedChange {
  const codeUnread = 'unread' in code ? code.unread : null;
  const check = new CodeCheck(change, 'unread' in code ? NO_FACTS : code);
  const found = codeUnread === null ? check.findings(pageOf) : [];
  const asked = askFindings(change.asks, pageOf, allPages);
  const pages = pagesOf(change, pageOf);
  const byLine = new Map<number, Finding[]>();
  for (const finding of found) {
    byLine.set(finding.line, [...(byLine.get(finding.line) ?? []), finding]);
  }
  const standing = (line: number, isKnown = true): Standing => (codeUnread !== null || !isKnown ? 'unchecked' : standingOf(byLine.get(line) ?? []));
  const checked = <T extends { readonly line: number }>(items: readonly T[]): readonly (T & { readonly standing: Standing })[] => items.map((item) => ({ ...item, standing: standing(item.line) }));
  return {
    change,
    // What the pages say does not hang on the facts of the code.
    asks: change.asks.map((one) => ({ ...one, standing: standingOf(asked.filter(({ line }) => line === one.line)) })),
    newComponents: checked(change.newComponents),
    newMembers: checked(change.newMembers),
    edges: checked(change.edges),
    changed: checked(change.changed),
    gone: checked(change.gone),
    decisions: change.decisions.map((one) => ({ ...one, standing: standing(one.line, one.stance !== 'new'), path: check.decision(one.id)?.path ?? null })),
    affected: check.affected(),
    usersUnknown: check.usersUnknown(),
    unsure: check.unsure(),
    pages: pages.pages,
    pagesNotCompared: pages.notCompared,
    codeUnread,
    leftOut: 'unread' in code ? [] : code.leftOut,
    findings: [...(codeUnread === null ? change.findings.map((one) => check.withExample(one)) : change.findings), ...asked, ...found, ...pages.findings].sort((a, b) => a.line - b.line),
  };
}

function standingOf(findings: readonly Finding[]): Standing {
  const worst = (['contradicts', 'not_found'] as const).find((weight) => findings.some((one) => one.weight === weight));
  return worst ?? (findings.some(({ kind }) => OPEN.includes(kind)) ? 'unchecked' : 'agrees');
}

function pagesOf(change: PlannedChange, pageOf: ReadPage): Pick<CheckedChange, 'pages' | 'findings'> & { readonly notCompared: readonly string[] } {
  if (isRefused(change.findings)) {
    return { pages: [], findings: [], notCompared: [...new Set(change.pages.map(({ page }) => page))] };
  }
  const results = weavePages(change.pages, pageOf, pageOf).map(({ path, now, woven }) => {
    return { path, findings: woven.woven ? [] : woven.findings, page: woven.woven && !isUnread(now) ? comparePage(path, now, woven.result) : null };
  });
  return {
    pages: results.flatMap(({ page }) => (page === null ? [] : [page])),
    findings: results.flatMap(({ findings }) => findings),
    notCompared: results.filter(({ page }) => page === null).map(({ path }) => path),
  };
}
