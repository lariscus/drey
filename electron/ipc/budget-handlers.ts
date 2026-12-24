import { ipcMain } from 'electron';
import { IPC_CHANNELS, type BudgetsView } from '../../shared/ipc-api';
import { KEY_FINGERPRINT } from '../../shared/budget';
import type { BudgetService } from '../budget';

export interface BudgetHandlerDeps {
  budgets: BudgetService;
}

/** The month budget per API key (req-871): read, and set or remove one. */
export function registerBudgetHandlers({ budgets }: BudgetHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.budgetList, (): Promise<BudgetsView> => budgets.view());
  ipcMain.handle(IPC_CHANNELS.budgetSet, (_event, change: unknown): Promise<BudgetsView> => {
    const { key, label, monthlyBudgetUsd } = (change ?? {}) as Record<string, unknown>;
    const amount = monthlyBudgetUsd === null || (typeof monthlyBudgetUsd === 'number' && Number.isFinite(monthlyBudgetUsd) && monthlyBudgetUsd > 0);
    if (typeof key !== 'string' || !KEY_FINGERPRINT.test(key) || typeof label !== 'string' || !amount) {
      return Promise.reject(new Error('a budget is a key fingerprint, a label and an amount above 0 (or null)'));
    }
    return budgets.set({ key, label, monthlyBudgetUsd: monthlyBudgetUsd as number | null });
  });
}
