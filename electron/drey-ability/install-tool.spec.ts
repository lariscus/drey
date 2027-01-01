import { describe, expect, it, vi } from 'vitest';
import type { OfferedPlugin, OfferedPluginsView } from '../../shared/ipc/offered-plugins';
import type { AbilityCall } from '../../shared/plugin-api';
import { installTool, offeredLines } from './install-tool';

const plugin = (name: string, over: Partial<OfferedPlugin> = {}): OfferedPlugin => ({ id: name.toLowerCase(), name, description: `About ${name}`, version: '0.2.0', size: 2_100_000, installed: null, act: 'install', blocked: null, waits: false, ...over });
const HERE = { version: '0.1.0', offByDefault: false };
const LIST = [plugin('Pictures'), plugin('Crew', { installed: HERE, act: 'update' }), plugin('Larchitect', { installed: HERE, act: null }), plugin('Later', { blocked: { newerDrey: true, reason: 'Needs a newer Drey' } })];
const call = (from: AbilityCall['from'], signal = new AbortController().signal): AbilityCall => ({ from, signal }) as AbilityCall;
const PICTURES = { plugin: 'pictures' };

/** `after`: how the list stands once the installation ended; it ends without an error in each case. */
function over(view: Partial<OfferedPluginsView> = {}, after: Partial<OfferedPluginsView> = {}) {
  let now: OfferedPluginsView = { plugins: LIST, run: null, failed: null, ...view };
  const offered = { view: async () => now, install: vi.fn(async (): Promise<void> => void (now = { ...now, ...after })), cancel: vi.fn() };
  return { offered, tool: installTool({ offered }) };
}

describe('a plugin of the list, offered by Pia', () => {
  it('is named only where a press would install it, and nothing is said where there is none', async () => {
    expect((await offeredLines(over()))?.split('\n').slice(1)).toEqual(['- Pictures: About Pictures']);
    expect(await offeredLines(over({ plugins: LIST.slice(1) }))).toBeNull();
  });

  it('has a card in the words of the list, and is installed by the click alone', async () => {
    const { offered, tool } = over({}, { plugins: [plugin('Pictures', { installed: HERE, act: null, waits: true })] });
    expect(await tool.card!(PICTURES, call('chat'))).toEqual({ title: 'Install Pictures', text: 'About Pictures · 0.2.0 · 2 MB', button: 'Install' });
    expect(offered.install).not.toHaveBeenCalled();
    expect(await tool.run(PICTURES, call('click'))).toMatchObject({ brief: 'Runs after a restart' });
    expect(offered.install).toHaveBeenCalledWith('pictures');
  });

  it.each(['Crew', 'Larchitect', 'Later', '../pictures'])('has no card for %s', async (name) => {
    expect(await over().tool.card!({ plugin: name }, call('chat'))).toBe(`"${name}" is not among the plugins that can be installed now. Those are: Pictures.`);
  });

  it('keeps the card for another press while an installation runs', async () => {
    const { tool } = over({ run: { id: 'crew', phase: 'downloading', loaded: null } });
    expect(await tool.card!(PICTURES, call('click'))).toMatch(/is being installed/);
    expect(await tool.card!(PICTURES, call('chat'))).toMatchObject({ title: 'Install Pictures' });
  });

  it('says why it was not installed', async () => {
    await expect(over({}, { failed: { id: 'pictures', message: 'No connection.' } }).tool.run(PICTURES, call('click'))).rejects.toThrow('No connection.');
    await expect(over().tool.run(PICTURES, call('click'))).rejects.toThrow('Nothing was installed.');
  });

  it('ends the download at his Stop', async () => {
    const stop = new AbortController();
    const { offered, tool } = over();
    offered.install.mockImplementation(async () => stop.abort());
    await tool.run(PICTURES, call('click', stop.signal)).catch(() => undefined);
    expect(offered.cancel).toHaveBeenCalledOnce();
  });
});
