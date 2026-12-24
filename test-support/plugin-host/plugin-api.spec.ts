// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fakeMainContext } from './main-context';
import { addTexts, fakePluginApi } from './plugin-api';

describe('the fake host of a window side', () => {
  it('draws settings and boards with the real builders, over the texts of Drey and of the plugin', () => {
    addTexts('fake', { 'fake.hello': 'Hello {name}' });
    const { api } = fakePluginApi();
    const card = api.ui.settings.card({ title: api.i18n.lookup('fake.hello', { name: 'Ada' }) });
    expect(card.element.textContent).toContain('Hello Ada');
    const board = api.ui.createBoard({ id: 'fake.board', label: 'Board', renderCard: () => document.createElement('p') });
    board.update([{ id: 'one', name: 'One', cards: [{ key: 'a', filterText: 'a' }] }]);
    expect(board.element.querySelector('[data-lane="one"] [data-key="a"]')).not.toBeNull();
  });

  it('hears the events of its main side and calls it', async () => {
    const main = fakeMainContext();
    main.ctx.ipc.handle('ping', (payload) => ({ echo: payload }));
    const { api, emit } = fakePluginApi({ backend: { invoke: main.invoke } });
    const heard = vi.fn();
    const off = api.backend.on('pong', heard);
    emit('pong', 1);
    off();
    emit('pong', 2);
    expect(heard.mock.calls).toEqual([[1]]);
    expect(await api.backend.invoke('ping', 'x')).toEqual({ echo: 'x' });
  });

  it('keeps what the plugin registered until it takes it back', () => {
    const { api, registered } = fakePluginApi();
    const undo = api.commands.register({ id: 'fake.run', label: 'Run', run: () => undefined });
    api.ui.registerWidget({ id: 'fake', title: 'Fake', mount: () => () => undefined } as unknown as Parameters<typeof api.ui.registerWidget>[0]);
    expect(registered.map(({ member }) => member)).toEqual(['commands.register', 'ui.registerWidget']);
    undo();
    expect(registered.map(({ member }) => member)).toEqual(['ui.registerWidget']);
  });

  it('names a member nobody gave, also one that hands back more than its undo', () => {
    const { api } = fakePluginApi();
    expect(() => api.documents.active()).toThrow('the fake host has no documents.active');
    expect(() => api.ui.registerView).toThrow('the fake host has no ui.registerView');
  });
});
