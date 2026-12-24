import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_CONFIG, type AppConfig } from '../../shared/app-config';
import { BudgetLedger } from './budget-ledger';
import { BudgetService } from './budget-service';
import { keyFingerprint } from './key-fingerprint';

const NOW = new Date(2026, 11, 12, 10);

function rig(llm: Partial<AppConfig['llm']>) {
  let config: AppConfig = { ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, ...llm } };
  const files = new Map<string, string>();
  let changed = 0;
  const ledger = new BudgetLedger('/budgets', {
    readFile: async (file) => {
      const text = files.get(file);
      if (text === undefined) {
        throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      }
      return text;
    },
    writeFile: async (file, text) => void files.set(file, text),
  }, () => undefined);
  const service = new BudgetService({
    config: { get: () => config, patch: (patch) => (config = { ...config, ...patch }) },
    ledger,
    now: () => NOW,
    changed: () => changed++,
  });
  return { service, files, changed: () => changed, config: () => config };
}

describe('BudgetService — the month budget per API key (req-871)', () => {
  it('fingerprints the key like the Crew runner does (the same vector)', () => {
    expect(keyFingerprint('sk-ant-test')).toBe('70ef48b31f60aee2');
  });

  it("knows the hosted connection's key by its fingerprint, never a local model's or a CLI's", () => {
    expect(rig({ provider: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKeys: { 'anthropic https://api.anthropic.com': 'sk-ant-test', 'openrouter https://openrouter.ai/api/v1': 'sk-other' } }).service.connection()).toEqual({ key: '70ef48b31f60aee2', label: 'Anthropic API' });
    expect(rig({ provider: 'lmstudio', baseUrl: 'http://localhost:1234/v1', apiKeys: { 'lmstudio http://localhost:1234/v1': 'x' } }).service.connection()).toBeNull();
    expect(rig({ provider: 'claude-code', apiKeys: {} }).service.connection()).toBeNull();
  });

  it('sets a budget in the config and sums the reports of the month on its key; a ref reported again replaces', async () => {
    const { service, changed, config } = rig({ provider: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKeys: { 'anthropic https://api.anthropic.com': 'sk-ant-test', 'openrouter https://openrouter.ai/api/v1': 'sk-other' } });
    await service.set({ key: '70ef48b31f60aee2', label: 'Anthropic API', monthlyBudgetUsd: 25 });
    expect(config().budgets).toEqual([{ key: '70ef48b31f60aee2', label: 'Anthropic API', monthlyBudgetUsd: 25 }]);
    await service.addSpend({ key: null, ref: 'assistant:1', at: NOW.toISOString(), costUsd: 1.5 });
    await service.addSpend({ key: '70ef48b31f60aee2', ref: 'runs:key:2026-12', at: NOW.toISOString(), costUsd: 4 });
    await service.addSpend({ key: '70ef48b31f60aee2', ref: 'runs:key:2026-12', at: NOW.toISOString(), costUsd: 6 });
    const before = changed();
    await service.addSpend({ key: '70ef48b31f60aee2', ref: 'runs:key:2026-12', at: NOW.toISOString(), costUsd: 6 });
    expect(changed()).toBe(before);
    expect((await service.view()).budgets).toEqual([{ key: '70ef48b31f60aee2', label: 'Anthropic API', monthlyBudgetUsd: 25, spentUsd: 7.5 }]);
  });

  it('drops a report on the connection when it has no hosted key, and a broken one', async () => {
    const { service, files } = rig({ provider: 'lmstudio', baseUrl: 'http://localhost:1234/v1', apiKeys: {} });
    await service.addSpend({ key: null, ref: 'a', at: NOW.toISOString(), costUsd: 1 });
    await service.addSpend({ key: '0123456789abcdef', ref: 'b', at: 'never', costUsd: 1 });
    expect(files.size).toBe(0);
  });
});
