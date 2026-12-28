import { describe, expect, it, vi } from 'vitest';
import { newProfile } from '../../shared/app-config';
import type { OwnerChatSent } from '../../shared/plugin-api';
import { awayWorld } from './away-chat.spec-support';

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => '' } }));

const chatOf = (sent: OwnerChatSent): string => (sent as { chat: string }).chat;

describe('the profiles on a page outside Drey (ADR-0204, ADR-0215)', () => {
  const world = () => {
    const w = awayWorld();
    w.config.profiles.all['p2'] = { ...newProfile('Proofreader'), instructions: 'Correct the spelling.' };
    const started = w.start();
    let key = 0;
    const send = (chat: string | null, more: { readonly profile?: string } = {}) => started.page.send({ key: `k${++key}`, chat, text: 'Hello', ...more });
    return { w, send, ...started };
  };
  const BOTH = [{ id: 'pia', name: 'Pia' }, { id: 'p2', name: 'Proofreader' }];

  it('are there to choose for a new chat and for each chat, and his pick answers and stays', async () => {
    const { w, page, send } = world();
    expect(await page.state()).toMatchObject({ kind: 'on', profiles: { options: BOTH, selected: 'pia' } });
    const heard: boolean[] = [];
    w.script.run = async ({ all }) => (heard.push(all.includes('Correct the spelling.')), 'Answer.');
    const chat = chatOf(await send(null));
    expect(await page.read(chat)).toMatchObject({ model: 'm1', profiles: { options: BOTH, selected: 'pia' } });
    await send(chat, { profile: 'p2' });
    await send(chat);
    expect(heard).toEqual([false, true, true]);
    const view = (await page.read(chat))!;
    expect([view.model, view.profiles?.selected, view.refused, view.turns.map(({ profile }) => profile)]).toEqual(['Proofreader · m1', 'p2', undefined, [undefined, undefined, undefined, 'Proofreader', undefined, 'Proofreader']]);
  });

  it('one that was deleted answers nothing and says why, until he picks another or it is back', async () => {
    const { w, page, send } = world();
    const chat = chatOf(await send(null, { profile: 'p2' }));
    const { p2, ...left } = w.config.profiles.all;
    w.config.profiles.all = left;
    const calls = w.seen.calls;
    expect(await send(chat)).toEqual({ kind: 'refused', why: 'failed', text: 'Not sent: this profile was deleted. Pick another one.' });
    expect(w.seen.calls).toBe(calls);
    const shut = (await page.read(chat))!;
    expect([shut.model, shut.profiles, shut.refused, shut.turns]).toEqual([undefined, { options: [BOTH[0]], selected: 'p2' }, expect.stringContaining('deleted'), expect.objectContaining({ length: 2 })]);
    w.config.profiles.all = { ...left, p2: p2! };
    expect((await send(chat)).kind).toBe('answered');
    w.config.profiles.all = left;
    expect((await send(chat, { profile: 'pia' })).kind).toBe('answered');
    expect(await page.read(chat)).not.toHaveProperty('refused');
  });

  it('another made the default later does not answer a chat that has the first one', async () => {
    const { w, page, send } = world();
    const chat = chatOf(await send(null));
    w.config.profiles.default = 'p2';
    await send(chat);
    expect((await page.read(chat))!.profiles?.selected).toBe('pia');
    expect(await page.state()).toMatchObject({ profiles: { selected: 'p2' } });
  });

  it('a model picked in a window of Drey is not taken for one of the same name at another provider', async () => {
    const { w, page, desk, send } = world();
    const { chatPath: chat } = await desk('q', null, { profile: 'pia', pickedModel: { id: 'big', provider: 'openai-compat', baseUrl: w.config.llm.baseUrl } });
    expect((await page.read(chat))!.model).toBe('big');
    w.config.llm.provider = 'anthropic';
    expect((await page.read(chat))!.refused).toContain('big');
    expect((await send(chat)).kind).toBe('refused');
    // Picking the same profile takes it back to its own model.
    expect((await send(chat, { profile: 'pia' })).kind).toBe('answered');
  });
});
