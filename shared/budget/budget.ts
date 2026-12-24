/**
 * req-871: a month budget per API key — the pure half both processes share.
 *
 * A key is known only by its fingerprint (16 hex characters of SHA-256("drey-key:" + key), computed where the key
 * is read and never stored with it). `app-config.json` keeps `budgets[]`: the fingerprint, a label and the budget.
 * What was spent sits in one ledger per key, `<userData>/budgets/<fingerprint>.jsonl`, one JSON line per report
 * `{"v":1,"ref","at","costUsd"}`: a later line with the same `ref` replaces the earlier one (a sum that grows, such
 * as the crew's runs this month, is reported again under one ref), lines older than the previous month fall off.
 * The base keeps the ledger, not the crew: the Assistant's own chats count too, without the tickets plugin or a
 * running engine. A changed key is a new fingerprint, so its budget has to be set again.
 * A spent budget only warns the Assistant. The crew takes the next model of the class until the month ends;
 * a ticket on a fixed route waits.
 */

/** One budget as the config keeps it. */
export interface BudgetEntry {
  /** The key's fingerprint. */
  readonly key: string;
  /** What the ring and the settings name it: the connection or the account it was set on. */
  readonly label: string;
  readonly monthlyBudgetUsd: number;
}

/** One budget and what was spent on its key this month. */
export interface BudgetView extends BudgetEntry {
  readonly spentUsd: number;
}

/** The budgets, the month they count, and the key of the Assistant's own connection (null without a hosted key). */
export interface BudgetsView {
  /** `2026-12`, local time. */
  readonly month: string;
  readonly budgets: readonly BudgetView[];
  readonly connection: { readonly key: string; readonly label: string } | null;
}

/** A change of a budget: a number above 0 sets it, null removes it. */
export interface BudgetChange {
  readonly key: string;
  readonly label: string;
  readonly monthlyBudgetUsd: number | null;
}

/** One report of spend. `key: null` = the Assistant's own connection; the main process puts its key in. */
export interface SpendReport {
  readonly key: string | null;
  /** Unique per spend; a later report with the same ref replaces the earlier one. */
  readonly ref: string;
  /** ISO: when it was spent — the month it counts in. */
  readonly at: string;
  readonly costUsd: number;
}

/** One line of a key's ledger. */
export interface SpendLine {
  readonly ref: string;
  readonly at: string;
  readonly costUsd: number;
}

export const KEY_FINGERPRINT = /^[0-9a-f]{16}$/;

/** `2026-12` — an instant's month in local time. */
export const monthKeyOf = (at: Date): string => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}`;

/** The month before `month` (`2026-01` → `2025-12`). */
export function previousMonthKey(month: string): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return monthKeyOf(new Date(year, number - 2, 1));
}

const amount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

function lineOf(text: string): SpendLine | null {
  try {
    const { ref, at, costUsd } = JSON.parse(text) as Record<string, unknown>;
    return typeof ref === 'string' && ref !== '' && typeof at === 'string' && !Number.isNaN(Date.parse(at)) && amount(costUsd) ? { ref, at, costUsd } : null;
  } catch {
    return null;
  }
}

/** A ledger's lines, the last one per ref kept, in file order; a broken line is skipped. */
export function parseSpendLines(text: string): readonly SpendLine[] {
  const byRef = new Map<string, SpendLine>();
  for (const raw of text.split('\n')) {
    const line = raw.trim() === '' ? null : lineOf(raw);
    if (line !== null) {
      byRef.delete(line.ref);
      byRef.set(line.ref, line);
    }
  }
  return [...byRef.values()];
}

/** Whether a write of the parsed lines would drop one nobody could read. */
export const hasDamagedLine = (text: string): boolean => text.split('\n').some((raw) => raw.trim() !== '' && lineOf(raw) === null);

export const spendLineText = (line: SpendLine): string => `${JSON.stringify({ v: 1, ref: line.ref, at: line.at, costUsd: line.costUsd })}\n`;

/** What was spent in `month`, to the cent's hundredth. */
export function spentIn(lines: readonly SpendLine[], month: string): number {
  const sum = lines.filter((line) => monthKeyOf(new Date(line.at)) === month).reduce((total, line) => total + line.costUsd, 0);
  return Math.round(sum * 10_000) / 10_000;
}

/** The lines a write keeps: the report replacing its ref, nothing older than the month before the report's. */
export function linesKept(lines: readonly SpendLine[], report: SpendLine): readonly SpendLine[] {
  const keepFrom = previousMonthKey(monthKeyOf(new Date(report.at)));
  return [...lines.filter((line) => line.ref !== report.ref && monthKeyOf(new Date(line.at)) >= keepFrom), report];
}

/** The config's `budgets` as far as they hold: a fingerprint, a label, an amount above 0; one per key. */
export function normalizeBudgets(raw: unknown): BudgetEntry[] {
  const seen = new Set<string>();
  const kept: BudgetEntry[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const { key, label, monthlyBudgetUsd } = (item ?? {}) as Record<string, unknown>;
    if (typeof key === 'string' && KEY_FINGERPRINT.test(key) && !seen.has(key) && amount(monthlyBudgetUsd) && monthlyBudgetUsd > 0) {
      seen.add(key);
      kept.push({ key, label: typeof label === 'string' && label.trim() !== '' ? label.trim() : key, monthlyBudgetUsd });
    }
  }
  return kept;
}

/** The budgets with `change` applied: set or replaced under its key, or removed with null. */
export function budgetsChanged(budgets: readonly BudgetEntry[], change: BudgetChange): BudgetEntry[] {
  const others = budgets.filter((entry) => entry.key !== change.key);
  return change.monthlyBudgetUsd === null ? others : [...others, { key: change.key, label: change.label, monthlyBudgetUsd: change.monthlyBudgetUsd }];
}

/** A budget typed in a field: '' = none (null), `$`, a comma and two decimals accepted; else 'invalid'. */
export function parseBudget(text: string): number | null | 'invalid' {
  const trimmed = text.trim().replace(/^\$/, '').trim();
  if (trimmed === '') {
    return null;
  }
  const value = Number(trimmed.replace(',', '.'));
  return Number.isFinite(value) && value > 0 && /^\d+([.,]\d{1,2})?$/.test(trimmed) ? value : 'invalid';
}

/** The used share of a budget in whole percent, held at 100 once over. */
export const budgetPercentOf = (budget: Pick<BudgetView, 'monthlyBudgetUsd' | 'spentUsd'>): number =>
  Math.min(100, Math.round((budget.spentUsd / budget.monthlyBudgetUsd) * 100));
