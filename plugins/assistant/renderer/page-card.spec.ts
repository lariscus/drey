// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { ConversationCardContext, DreyPluginApi, RunningTool } from '../../../shared/plugin-api/renderer';
import type { WebTabPage } from '../../../shared/plugin-api/web-tabs';
import strings from '../strings.en.json';
import { liveCards, pageCardRenderer } from './page-card';

const waiting: WebTabPage = { site: 'ferries.example', address: 'https://ferries.example/check', title: '<b>x</b>', state: 'waiting', need: { id: 'n1', kind: 'check' } };
const tool = (page?: WebTabPage, state: RunningTool['state'] = 'running'): RunningTool => ({ id: 'c', name: 'web_fetch', argsJson: '{}', state, ...(page === undefined ? {} : { page }) });

describe('the card of a page that needs him', () => {
  it('stands only while the running call waits', () => {
    const cards = (page?: WebTabPage, state?: RunningTool['state']): number => liveCards({ id: 'a#t1', tools: [tool(page, state)] }).length;
    expect([cards(waiting), cards(waiting, 'done'), cards({ ...waiting, state: 'opened' }), cards()]).toEqual([1, 0, 0, 0]);
  });

  it('asks with its own title where he may be signed in', () => {
    const api = { i18n: { t: (key: string) => (strings as Record<string, string>)[key] } } as unknown as DreyPluginApi;
    const [card] = liveCards({ id: 'a#t1', tools: [tool({ ...waiting, need: { id: 'n1', kind: 'signed-in' } })] });
    const text = pageCardRenderer(api, []).draw(card!, {} as ConversationCardContext).node.textContent;
    expect(text).toMatch(/^May the Assistant use this site\?ferries\.example.*may be signed in there/);
  });

  it('hands his press to the main side once', () => {
    const invoke = vi.fn(async () => true);
    const api = { backend: { invoke }, i18n: { t: (key: string) => (strings as Record<string, string>)[key] } } as unknown as DreyPluginApi;
    const [card] = liveCards({ id: 'a#t1', tools: [tool(waiting)] });
    const { node } = pageCardRenderer(api, []).draw(card!, {} as ConversationCardContext);
    expect(node.querySelector('.target-card-title')?.textContent).toBe('This page needs youferries.example');
    expect(node.textContent).toContain('It asks whether you are a person.');
    const [skip, go] = [...node.querySelectorAll('button')];
    expect([skip?.textContent, go?.textContent]).toEqual(['Go on without it', 'Continue']);
    go?.click();
    skip?.click();
    expect(invoke.mock.calls).toEqual([['chat:pageAnswer', { need: 'n1', answer: 'continue' }]]);
  });
});
