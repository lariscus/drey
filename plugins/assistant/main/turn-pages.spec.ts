import { describe, expect, it } from 'vitest';
import type { ChatToolEntry } from '../../../shared/conversation';
import type { ToolCallEvent } from '../../../shared/llm';
import type { WebTabPage } from '../../../shared/plugin-api';
import { TurnPages } from './turn-pages';

const start = (id: string, name = 'web_fetch'): ToolCallEvent => ({ phase: 'start', id, name, argsJson: '{}' });
const page = (site: string): WebTabPage => ({ site, address: `https://${site}/`, title: site, state: 'read', need: { id: 'n', kind: 'check' } });
const call = (id: string, name = 'web_fetch'): ChatToolEntry[] => [
  { kind: 'call', id, name, arguments: {} },
  { kind: 'result', id, content: 'x' },
];

describe('TurnPages', () => {
  it('keeps what became of a page with the call that read it, although a model used one id twice', () => {
    const pages = new TurnPages();
    expect(pages.at(page('nobody.example'))).toBeNull();
    pages.heard(start('call-0', 'vault_read'));
    pages.heard(start('call-0'));
    pages.heard(start('call-0'));
    expect(pages.at(page('ferries.example'))?.name).toBe('web_fetch');
    expect(pages.meta([...call('call-0', 'vault_read'), ...call('call-0'), ...call('call-0')])).toEqual([
      { call: 4, site: 'ferries.example', address: 'https://ferries.example/', title: 'ferries.example', state: 'read' },
    ]);
  });
});
