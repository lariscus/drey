/**
 * IPC contract, budgets part (req-871) (`shared/ipc-api.ts` is the barrel): the month budget per API
 * key — read with what was spent, changed, and a push when either changed. The key itself never crosses: only its
 * fingerprint.
 */
import type { BudgetChange, BudgetsView } from '../budget';

export type { BudgetChange, BudgetEntry, BudgetsView, BudgetView, SpendReport } from '../budget';

export interface BudgetIpc {
  /** The budgets with this month's spend, and the Assistant's connection's key. Never rejects. */
  budgets(): Promise<BudgetsView>;
  /** Sets (an amount above 0) or removes (null) the budget of a key; answers the budgets after it. */
  setBudget(change: BudgetChange): Promise<BudgetsView>;
  /** A budget was changed or spent on; returns the unsubscribe. */
  onBudgetsChanged(listener: () => void): () => void;
}
