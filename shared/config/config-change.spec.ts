import { describe, expect, it } from 'vitest';
import { changedFields, withConfigChange } from './config-change';
import { DEFAULT_APP_CONFIG } from './defaults';
import type { AppConfig } from './schema';

const base: AppConfig = { ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, model: 'old', apiKeys: { a: '1', b: '2' } } };

describe('a change of the settings', () => {
  it('names the changed fields alone, and puts them onto another state', () => {
    const edited = structuredClone(base);
    edited.llm.maxOutputTokens = 5;
    edited.tools.webSearch.baseUrl = 'http://s';
    const fields = changedFields(base, edited);
    expect(fields).toEqual({ llm: { maxOutputTokens: 5 }, tools: { webSearch: { baseUrl: 'http://s' } } });

    const meanwhile = structuredClone(base);
    meanwhile.llm.model = 'new';
    meanwhile.tools.webSearch.approval = 'allow';
    const next = withConfigChange(meanwhile, { fields });
    expect(next.llm).toMatchObject({ model: 'new', maxOutputTokens: 5 });
    expect(next.tools.webSearch).toMatchObject({ approval: 'allow', baseUrl: 'http://s' });
    expect(meanwhile.llm.maxOutputTokens).toBe(base.llm.maxOutputTokens);
  });

  it('takes a removed key away, also after the way through IPC', () => {
    const edited = structuredClone(base);
    delete edited.llm.apiKeys['a'];
    expect(withConfigChange(base, structuredClone({ fields: changedFields(base, edited) })).llm.apiKeys).toEqual({ b: '2' });
  });

  it('never writes the budgets', () => {
    expect(withConfigChange(base, { fields: { budgets: [{ key: 'x' }] as never } }).budgets).toEqual(base.budgets);
  });
});
