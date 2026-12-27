// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host, which owns the catalog at runtime
import { i18n } from '../../../shared/i18n';
import type { ConversationCardContext, DreyPluginApi, RunningTool } from '../../../shared/plugin-api/renderer';
import type { PageSend, WebTabPage } from '../../../shared/plugin-api/web-tabs';
import strings from '../strings.en.json';
import { liveCards, pageCardRenderer } from './page-card';

const waiting: WebTabPage = { site: 'ferries.example', address: 'https://ferries.example/check', title: '<b>x</b>', state: 'waiting', need: { id: 'n1', kind: 'check' } };
const tool = (page?: WebTabPage, state: RunningTool['state'] = 'running'): RunningTool => ({ id: 'c', name: 'web_fetch', argsJson: '{}', state, ...(page === undefined ? {} : { page }) });

const draw = (send: PageSend): Element => {
  const api = { i18n } as unknown as DreyPluginApi;
  const [card] = liveCards({ id: 'a#t1', tools: [tool({ ...waiting, need: { id: 'n1', kind: 'send', send } })] });
  return pageCardRenderer(api, []).draw(card!, {} as ConversationCardContext).node;
};
const textsOf = (node: Element): (string | null)[] => [...node.querySelectorAll('dt, dd')].map((one) => one.textContent);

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

  it('shows all that would be sent, says that nothing is typed yet, and offers no lasting yes', () => {
    const fields = [{ label: 'Name', value: '<b>Robin</b>', typed: true }, { label: 'Phone', value: '', typed: false }, { label: 'Adults', value: '2', typed: false }];
    const node = draw({ fields, button: 'Reserve now' });
    expect(node.querySelector('b')?.textContent).toBe('Fill in and send this?');
    expect([...node.querySelectorAll('dt, dd')].map((one) => one.textContent)).toEqual(['Name', '<b>Robin</b>', 'Phone', 'stays empty', 'Adults', 'stays 2', 'Button', 'Reserve now']);
    expect(node.textContent).toContain('Nothing of this has been typed into the page yet.');
    expect([...node.querySelectorAll('button')].map((one) => one.textContent)).toEqual(['Deny', 'Allow once']);
    expect(draw({ fields: [], button: 'Choose' }).textContent).toMatch(/^Press this\?ferries\.exampleButtonChooseDeny/);
    expect(draw({ fields, button: null }).querySelector('b')?.textContent).toBe('Fill this in?');
  });

  it('shows what goes along unseen, another site, and a button that calls itself something else', () => {
    const also = [{ label: 'Insurance 49 euro', value: '', ticked: true as const }, { label: 'plan', value: 'premium' }, { label: 'key', value: '9f8a', mark: true as const }];
    const fields = [{ label: '', value: '', typed: true }];
    expect(textsOf(draw({ fields, button: 'Buy now', buttonName: 'Search', to: 'pay.example', also }))).toEqual([
      'no name', 'is cleared', 'Also sent', 'Insurance 49 euro (ticked)plan: premium1 hidden valuekey: 9f8a', 'Button', 'Buy now, but it calls itself Search', 'Goes to', 'pay.example',
    ]);
    expect(textsOf(draw({ fields: [], button: '' }))).toEqual(['Button', 'no name']);
  });

  it('folds away nothing that says something', () => {
    const node = draw({ fields: [], button: 'Send', also: Array.from({ length: 7 }, (_, at) => ({ label: `v${at}`, value: 'x' })) });
    expect(node.querySelector('details')).toBeNull();
    expect(node.querySelector('.page-send-given')?.childElementCount).toBe(7);
  });

  it('is allowed only once its end was in sight', () => {
    vi.stubGlobal('ResizeObserver', class { constructor(private readonly look: () => void) {} observe(): void { this.look(); } disconnect(): void { /* nothing is watched */ } });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
    const height = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(300);
    const node = draw({ fields: [], button: 'Send' });
    const allow = node.querySelectorAll('button')[1]!;
    const list = node.querySelector('dl')!;
    expect([allow.disabled, allow.title]).toEqual([true, 'Scroll to the end first']);
    list.scrollTop = 200;
    list.dispatchEvent(new Event('scroll'));
    expect([allow.disabled, allow.title]).toEqual([false, '']);
    height.mockReturnValue(100);
    expect(draw({ fields: [], button: 'Send' }).querySelectorAll('button')[1]?.disabled).toBe(false);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('asks for a release with what it means, and the reason is the only text of the model', () => {
    const release = (more: object, site: string): Element => {
      const [card] = liveCards({ id: 'a#t1', tools: [tool({ ...waiting, site, need: { id: 'n1', kind: 'release', release: { title: '<b>My trip</b>', reason: 'I have to open "Change booking".', ...more } } })] });
      return pageCardRenderer({ i18n } as unknown as DreyPluginApi, []).draw(card!, {} as ConversationCardContext).node;
    };
    const foreign = release({}, 'ferries.example');
    expect(foreign.querySelector('.target-card-title')?.textContent).toBe('Let the Assistant use this tab?ferries.example');
    expect(textsOf(foreign)).toEqual(['Tab', '<b>My trip</b>', 'Its reason', 'I have to open "Change booking".', 'Does then', 'Opens pages of this site', 'Still asks', 'Before it fills in or presses', 'Ends', 'When the tab leaves this site or closes, with Stop, and with this chat']);
    expect([...foreign.querySelectorAll('button')].map((one) => one.textContent)).toEqual(['Deny', 'Allow']);
    const app = release({ port: 4300 }, 'localhost:4300');
    expect(app.querySelector('.target-card-title')?.textContent).toBe('Let the Assistant do everything in this app?localhost:4300');
    expect(textsOf(app).slice(0, 4)).toEqual(['Runs on', 'This computer, port 4300', 'Does then', 'Everything in this app without asking, also send, change and delete']);
    expect([...app.querySelectorAll('button')].map((one) => one.textContent)).toEqual(['Deny', 'Allow everything here']);
  });

  it('lets him say that an address in his network is his own app, off at first, and says what that means before he allows it', () => {
    const invoke = vi.fn(async () => true);
    const [card] = liveCards({ id: 'a#t1', tools: [tool({ ...waiting, site: '192.168.1.20:8080', need: { id: 'n1', kind: 'release', release: { title: 'Planner', reason: 'x', network: true } } })] });
    const { node } = pageCardRenderer({ i18n, backend: { invoke } } as unknown as DreyPluginApi, []).draw(card!, {} as ConversationCardContext);
    document.body.append(node); // a tick tells of its change only where it stands in the page
    const tick = node.querySelector('input')!;
    const allow = node.querySelectorAll('button')[1]!;
    expect([node.querySelector('label')?.textContent, tick.checked, allow.textContent]).toEqual(['This is my own app', false, 'Allow']);
    expect(textsOf(node).slice(0, 4)).toEqual(['Runs on', 'Your network', 'Tab', 'Planner']);
    tick.click();
    expect([node.querySelector('b')?.textContent, allow.textContent]).toEqual(['Let the Assistant do everything in this app?', 'Allow everything here']);
    expect(textsOf(node).slice(0, 4)).toEqual(['Runs on', 'Your network', 'Does then', 'Everything in this app without asking, also send, change and delete']);
    expect(textsOf(node)).toContain('When the tab leaves this site or closes, with Stop, and with this chat');
    tick.click();
    expect(textsOf(node)).toContain('Before it fills in or presses');
    tick.click();
    allow.click();
    expect(invoke.mock.calls).toEqual([['chat:pageAnswer', { need: 'n1', answer: 'own-app' }]]);
    node.remove();
  });

  it('shows the whole address before a page opens', () => {
    const node = draw({ fields: [], button: null, opens: { address: 'https://ferries.example/x?d=4812', label: 'Delete' } });
    expect(node.querySelector('b')?.textContent).toBe('Open this page?');
    expect(textsOf(node)).toEqual(['Link', 'Delete', 'Address', 'https://ferries.example/x?d=4812']);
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
