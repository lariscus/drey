import { Injectable, inject } from '@angular/core';
import { budgetPercentOf, type BudgetView } from '../../../shared/budget';
import { toneOfPercent } from '../../../shared/usage-ring';
import { I18nService } from '../i18n';
import { StatusItemsService } from '../plugin-host';

/** Left of the plugins' account rings (15): a key's budget stands with them. */
const PRIORITY = 16;
/** A new month renews every budget: read again at least this often. */
const READ_EVERY_MS = 60 * 60 * 1000;

type Item = ReturnType<StatusItemsService['create']>;

/**
 * req-871: one status-bar ring per API key that has a month budget, named by the label it was set with
 * — the Assistant's connection or the crew account on that key — and (req-887) what is spent of it this month. Grey up to 80 %, amber above, red from 100 %;
 * the tooltip says spent, budget and the renewal. Read at start, on every change of a budget or its spend (the
 * main process pushes it) and hourly. A spent budget only warns the Assistant; the crew moves on.
 */
@Injectable({ providedIn: 'root' })
export class BudgetRingsService {
  private readonly statusItems = inject(StatusItemsService);
  private readonly i18n = inject(I18nService);
  private readonly items = new Map<string, Item>();
  private started = false;

  start(): void {
    if (this.started || typeof window === 'undefined' || window.dreyApi?.budgets === undefined) {
      return;
    }
    this.started = true;
    window.dreyApi.onBudgetsChanged(() => void this.read());
    window.setInterval(() => void this.read(), READ_EVERY_MS);
    void this.read();
  }

  private async read(): Promise<void> {
    const view = await window.dreyApi.budgets().catch(() => null);
    if (view !== null) {
      this.paint(view.budgets, new Date());
    }
  }

  private paint(budgets: readonly BudgetView[], now: Date): void {
    const seen = new Set<string>();
    for (const budget of budgets) {
      seen.add(budget.key);
      const percent = budgetPercentOf(budget);
      const spec = { text: this.textOf(budget, now), tooltip: this.tooltipOf(budget, now), ring: { percent, tone: toneOfPercent(percent) }, priority: PRIORITY };
      const item = this.items.get(budget.key);
      if (item === undefined) {
        this.items.set(budget.key, this.statusItems.create(spec));
      } else {
        item.update(spec);
      }
    }
    for (const [key, item] of this.items) {
      if (!seen.has(key)) {
        item.remove();
        this.items.delete(key);
      }
    }
  }

  /** req-887: the ring's text says what is spent of the budget this month (`Anthropic API · $12.00 of $50.00 · Dec`). */
  private textOf(budget: BudgetView, now: Date): string {
    const money = (usd: number): string => this.i18n.formatCurrency(usd, 'USD');
    const month = new Intl.DateTimeFormat(this.i18n.locale, { month: 'short' }).format(now);
    return this.i18n.t('budget.ring.item', { name: budget.label, spent: money(budget.spentUsd), budget: money(budget.monthlyBudgetUsd), month });
  }

  private tooltipOf(budget: BudgetView, now: Date): string {
    const money = (usd: number): string => this.i18n.formatCurrency(usd, 'USD');
    const renews = this.i18n.formatDate(new Date(now.getFullYear(), now.getMonth() + 1, 1));
    const over = budget.spentUsd - budget.monthlyBudgetUsd;
    return over > 0
      ? this.i18n.t('budget.ring.tip_over', { name: budget.label, over: money(over), spent: money(budget.spentUsd), budget: money(budget.monthlyBudgetUsd), date: renews })
      : this.i18n.t('budget.ring.tip', { name: budget.label, spent: money(budget.spentUsd), budget: money(budget.monthlyBudgetUsd), date: renews });
  }
}
