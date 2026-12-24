import { describe, expect, it } from 'vitest';
import { spendLineText } from '../../shared/budget';
import { BudgetLedger } from './budget-ledger';

const KEY = '70ef48b31f60aee2';
const OLD = { ref: 'old', at: '2026-12-01T10:00:00.000Z', costUsd: 4 };
const NEW = { ref: 'new', at: '2026-12-02T10:00:00.000Z', costUsd: 1 };

function rig(text: string) {
  const files = new Map<string, string>([['config', '']]);
  const held = { on: false };
  let main = '';
  const ledger = new BudgetLedger('/budgets', {
    readFile: async (file) => {
      main = file;
      if (held.on) {
        throw Object.assign(new Error('access denied'), { code: 'EIO' });
      }
      return files.get(file) ?? text;
    },
    writeFile: async (file, next) => void files.set(file, next),
  }, () => undefined);
  return { ledger, held, written: () => [...files].filter(([name]) => name !== 'config'), main: () => main };
}

describe('BudgetLedger with a file it cannot use', () => {
  it('writes nothing over a ledger it cannot read', async () => {
    const { ledger, held, written } = rig(spendLineText(OLD));
    held.on = true;
    await expect(ledger.add(KEY, NEW)).resolves.toBe(false);
    expect(written()).toEqual([]);
    held.on = false;
    await ledger.add(KEY, NEW);
    await expect(ledger.spent(KEY, '2026-12')).resolves.toBe(5);
  });

  it('copies a ledger with damaged lines before a write drops them', async () => {
    const damaged = `${spendLineText(OLD)}{"ref":"cut`;
    const { ledger, written, main } = rig(damaged);
    await ledger.add(KEY, NEW);
    const copies = written().filter(([name]) => name !== main());
    expect(copies.map(([, text]) => text)).toEqual([damaged]);
    await expect(ledger.spent(KEY, '2026-12')).resolves.toBe(5);
  });
});
