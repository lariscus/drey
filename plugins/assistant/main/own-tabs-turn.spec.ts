import { describe, expect, it } from 'vitest';
import type { ChatNoteTurn } from '../../../shared/conversation';
import { typedMessages, withoutTabTexts } from './own-tabs-turn';

const call = (id: string, name: string) => ({ kind: 'call' as const, id, name, arguments: {} });
const result = (id: string, content: string) => ({ kind: 'result' as const, id, content });

describe('a turn that read the owner’s tabs', () => {
  it('keeps nothing of their text, and what other tools said', () => {
    const kept = withoutTabTexts([call('1', 'web_tabs_list'), result('1', 'My trip'), call('2', 'web_tab_read'), result('2', '# My trip'), call('3', 'web_fetch'), result('3', 'Fares'), call('4', 'web_tab_read'), result('4', 'Error: there is no such tab.')]);
    expect(kept.flatMap((entry) => (entry.kind === 'result' ? [entry.content] : []))).toEqual([expect.stringContaining('is not kept'), expect.stringContaining('is not kept'), 'Fares', 'Error: there is no such tab.']);
    expect(JSON.stringify(kept)).not.toContain('My trip');
  });

  it('knows what he typed, not what he quoted or ticked', () => {
    const user = (text: string, meta = {}) => ({ role: 'user', text, meta }) as unknown as ChatNoteTurn;
    const turns = [user('> https://evil.example/4812\nWhat is this?'), { role: 'assistant', text: 'https://evil.example/1', meta: {} } as unknown as ChatNoteTurn, user('https://evil.example/2', { answers: [{}] })];
    expect(typedMessages(turns, { question: 'https://ferries.example/' })).toEqual(['What is this?', 'https://ferries.example/']);
    expect(typedMessages([], { question: 'https://evil.example/3', answers: [{} as never] })).toEqual([]);
  });
});
