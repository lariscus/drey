import { describe, expect, it } from 'vitest';
import { normalizeAppConfig, type AppConfig } from '../app-config';
import { keepUnknownSettings } from './unknown-keys';

/** What a save writes for a stored file, with one change made in this Drey. */
function saved(stored: Record<string, unknown>, change: (config: AppConfig) => AppConfig = (config) => config): Record<string, any> {
  return keepUnknownSettings(stored, change(normalizeAppConfig(stored)));
}

describe('keepUnknownSettings', () => {
  it('keeps what a newer Drey stored, at every depth', () => {
    const file = saved({ canvas: { grid: 8 }, editor: { textSize: 15, minimap: true }, tools: { webSearch: { provider: 'brave', region: 'de' } } });
    expect(file['canvas']).toEqual({ grid: 8 });
    expect(file['editor']).toMatchObject({ textSize: 15, minimap: true });
    expect(file['tools'].webSearch).toMatchObject({ provider: 'brave', region: 'de' });
  });

  it('writes the known settings as this Drey has them', () => {
    const file = saved({ editor: { textSize: 15, minimap: true } }, (config) => ({ ...config, editor: { ...config.editor, textSize: 17 } }));
    expect(file['editor']).toMatchObject({ textSize: 17, minimap: true });
    expect(keepUnknownSettings({}, normalizeAppConfig({}))).toEqual(normalizeAppConfig({}));
  });

  it('does not bring back what the owner removed', () => {
    const stored = {
      llm: { contextWindows: { 'some-model': 32000 } },
      spellcheck: { languageWords: { de: ['Drey'] } },
      keybindings: { overrides: { 'app.search': 'Mod+Shift+F' } },
      tools: { servers: [{ id: 'one', name: 'one', transport: { kind: 'stdio', command: 'one', args: [], env: { TOKEN: 'x' } } }] },
    };
    const file = saved(stored, (config) => ({
      ...config,
      llm: { ...config.llm, contextWindows: {} },
      spellcheck: { ...config.spellcheck, languageWords: {} },
      keybindings: { ...config.keybindings, overrides: {} },
      tools: { ...config.tools, servers: config.tools.servers.map((server) => ({ ...server, transport: { kind: 'stdio', command: 'one', args: [], env: {} } })) },
    }));
    expect(file['llm'].contextWindows).toEqual({});
    expect(file['spellcheck'].languageWords).toEqual({});
    expect(file['keybindings'].overrides).toEqual({});
    expect(file['tools'].servers[0].transport.env).toEqual({});
  });

  it('keeps a key of a list entry with its entry, and drops it when the server became another one', () => {
    const server = (url: string) => ({ id: 'docs', name: 'Docs', enabled: true, approval: 'ask' as const, transport: { kind: 'http' as const, url, headers: {} } });
    const stored = { tools: { servers: [{ ...server('https://gone.example'), id: 'gone' }, { ...server('https://a.example'), mayReadAll: true }] } };
    const to = (url: string) => saved(stored, (config) => ({ ...config, tools: { ...config.tools, servers: [server(url)] } }))['tools'].servers;
    expect(to('https://a.example')).toEqual([{ ...server('https://a.example'), mayReadAll: true }]);
    expect(to('https://b.example')).toEqual([server('https://b.example')]);
  });

  it('drops the settings this Drey removed itself', () => {
    const file = saved({ entry: {}, templates: { snippets: [] }, editor: { fontScale: 2, trackChanges: true }, tools: { vault: { enabled: false, write: 'auto' }, templates: { enabled: true, write: 'auto' } } });
    expect(file).toEqual(normalizeAppConfig({ tools: { vault: { write: 'off' } } }));
  });
});
