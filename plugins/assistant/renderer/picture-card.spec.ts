// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { WaitingPicture } from '../../../shared/conversation';
import type { ConversationCardContext, DreyPluginApi, RunningTool } from '../../../shared/plugin-api/renderer';
import strings from '../strings.en.json';
import { liveCards } from './page-card';
import { pictureCardRenderer } from './picture-card';

const picture: WaitingPicture = { id: 'picture-1', picture: 'drey-asset://web/looked/x/a.jpg', page: 'https://fjord.example/thisted?k=1', site: 'fjord.example/thisted', caption: '<b>The harbour</b>', author: 'M. Holm', licence: 'CC BY 4.0', fetched: '27 Dec 2026', note: 'trips/plan.md', heading: 'Monday' };
const running = (state: RunningTool['state'], waits?: WaitingPicture): RunningTool => ({ id: 'c', name: 'vault_insert_picture', argsJson: '{}', state, ...(waits === undefined ? {} : { picture: waits }) });

function drawn(data: WaitingPicture) {
  const [invoke, openExternal] = [vi.fn(async () => true), vi.fn(async () => undefined)];
  const t = (key: string, params: Record<string, string> = {}): string => (strings as Record<string, string>)[key]!.replace(/\{(\w+)\}/g, (_, name: string) => params[name]!);
  const api = { backend: { invoke }, links: { openExternal }, i18n: { t } } as unknown as DreyPluginApi;
  const [card] = liveCards({ id: 'a#t1', tools: [running('running', data)] });
  return { node: pictureCardRenderer(api, []).draw(card!, {} as ConversationCardContext).node, invoke, openExternal };
}
const facts = (node: HTMLElement): string[] => [...node.querySelectorAll('dt, dd')].map((one) => one.textContent ?? '');

describe('the card of a picture for a note', () => {
  it('stands only while the call waits', () => {
    expect([running('running', picture), running('done', picture), running('running')].map((tool) => liveCards({ id: 'a#t1', tools: [tool] }).length)).toEqual([1, 0, 0]);
  });

  it('shows the picture and all that is written with it, as words', () => {
    const { node } = drawn(picture);
    expect(node.querySelector('img')?.getAttribute('src')).toBe(picture.picture);
    expect(node.querySelector('.insert-picture-caption')?.textContent).toBe('<b>The harbour</b>');
    expect(facts(node)).toEqual(['From', 'fjord.example/thisted', 'By', 'M. Holm', 'Licence', 'CC BY 4.0, as the page says', 'Fetched', '27 Dec 2026', 'Into', 'plan.md, Monday']);
  });

  it('says that the page states no licence, and has no line for an author nobody names', () => {
    const { author: _author, licence: _licence, heading: _heading, ...bare } = picture;
    expect(facts(drawn(bare).node)).toEqual(['From', 'fjord.example/thisted', 'Licence', 'Not stated on the page', 'Fetched', '27 Dec 2026', 'Into', 'plan.md']);
  });

  it('hands over his press once, and opens the page in his browser', () => {
    const { node, invoke, openExternal } = drawn(picture);
    const [from, insert, cancel] = [...node.querySelectorAll('button')];
    from!.click();
    expect(openExternal).toHaveBeenCalledWith(picture.page);
    expect([insert!.textContent, cancel!.textContent]).toEqual(['Insert', 'Cancel']);
    insert!.click();
    cancel!.click();
    expect(invoke.mock.calls).toEqual([['chat:pictureAnswer', { id: 'picture-1', insert: true }]]);
  });
});
