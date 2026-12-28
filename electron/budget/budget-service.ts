import { budgetsChanged, monthKeyOf, type BudgetChange, type BudgetsView, type SpendReport } from '../../shared/budget';
import type { AppConfig } from '../../shared/app-config';
import { PROVIDER_PRESETS } from '../../shared/app-config';
import { isLocalEndpoint } from '../../shared/config/local-endpoint';
import { llmKeyOf } from '../../shared/config/provider-keys';
import type { BudgetLedger } from './budget-ledger';
import { keyFingerprint } from './key-fingerprint';

export interface BudgetServiceDeps {
  readonly config: { get(): AppConfig; patch(patch: Partial<AppConfig>): AppConfig };
  readonly ledger: Pick<BudgetLedger, 'add' | 'spent'>;
  readonly now: () => Date;
  /** The budgets changed or were spent on: the window redraws its rings. */
  readonly changed: () => void;
}

/**
 * req-871: the month budgets per API key — the config's `budgets[]`, the ledger, and the key of the
 * Assistant's own connection. One owner for both settings places and every report of spend (the Assistant's
 * turns, Pia's, the crew's runs): a key shared by the Assistant and a crew account has one budget.
 */
export class BudgetService {
  constructor(private readonly deps: BudgetServiceDeps) {}

  /** The Assistant's hosted connection's key, as fingerprint and label; null for a local model or no key. */
  connection(): BudgetsView['connection'] {
    const llm = this.deps.config.get().llm;
    const preset = PROVIDER_PRESETS[llm.provider];
    const key = llmKeyOf(llm)?.trim() ?? '';
    if (preset.fieldGroup !== 'http' || key === '' || isLocalEndpoint(llm.provider, llm.baseUrl, llm.model)) {
      return null;
    }
    return { key: keyFingerprint(key), label: preset.label };
  }

  async view(): Promise<BudgetsView> {
    const month = monthKeyOf(this.deps.now());
    const budgets = await Promise.all(
      this.deps.config.get().budgets.map(async (entry) => ({ ...entry, spentUsd: await this.deps.ledger.spent(entry.key, month) })),
    );
    return { month, budgets, connection: this.connection() };
  }

  async set(change: BudgetChange): Promise<BudgetsView> {
    const budgets = budgetsChanged(this.deps.config.get().budgets, change);
    this.deps.config.patch({ budgets });
    this.deps.changed();
    return this.view();
  }

  /** Records a report; `key: null` books it on the Assistant's connection's key, dropped when it has none or a plugin's model answers. */
  async addSpend(report: SpendReport): Promise<void> {
    const key = report.key ?? (this.deps.config.get().llm.pluginModel === null ? this.connection()?.key : null) ?? null;
    if (key === null || !Number.isFinite(report.costUsd) || report.costUsd < 0 || Number.isNaN(Date.parse(report.at))) {
      return;
    }
    if (await this.deps.ledger.add(key, { ref: report.ref, at: report.at, costUsd: report.costUsd })) {
      this.deps.changed();
    }
  }
}
