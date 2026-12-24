import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { normalizeAppConfig, type AppConfig } from '../../../../shared/app-config';
import type { DreyApi, McpKeyChange } from '../../../../shared/ipc-api';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { SettingsService } from '../../services/settings.service';
import { SettingsMcp } from './settings-mcp';

describe('Settings, MCP server: the keys', () => {
  let fixture: ComponentFixture<SettingsMcp>;
  let disk: AppConfig;
  let canStoreKey: boolean;
  let made: number;
  const element = <T extends HTMLElement>(selector: string): T => (fixture.nativeElement as HTMLElement).querySelector<T>(selector)!;
  const box = (): HTMLInputElement => element('#mcp-ask-key');
  const action = (name: string, what: string): string => `[data-mcp-key="${name}"] [data-action="${what}"]`;
  const list = (): (string | null)[] => [...(fixture.nativeElement as HTMLElement).querySelectorAll('[data-mcp-key]')].map((row) => row.getAttribute('data-mcp-key'));
  const title = (): string => element('[data-settings-section="client"] .sc-head').textContent ?? '';
  const key = (name: string, lastUsed: string | null = null) => ({ name, key: `stored-${name}`, lastUsed });
  const snippet = (): string => element('.snippet').textContent ?? '';

  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function show(mcp: object): Promise<void> {
    disk = normalizeAppConfig({ mcp });
    window.dreyApi = {
      getConfig: () => Promise.resolve(structuredClone(disk)),
      getMcpStatus: () => Promise.resolve({ enabled: true, httpListening: true, httpPort: 4319, stdioBridgePath: 'bridge.js', canStoreKey }),
      changeMcpKey: (change: McpKeyChange) => {
        if (!canStoreKey) {
          return Promise.reject(new Error('no'));
        }
        const { keys } = disk.mcp;
        const next = { name: change.name, key: `invented-key-${++made}`, lastUsed: null };
        disk = {
          ...disk,
          mcp: { ...disk.mcp, keys: change.op === 'add' ? [...keys, next] : keys.flatMap((entry) => (entry.name !== change.name ? [entry] : change.op === 'renew' ? [next] : [])) },
        };
        return Promise.resolve();
      },
    } as unknown as DreyApi;
    const settings = TestBed.inject(SettingsService);
    await settings.load();
    settings.openScreen();
    fixture = TestBed.createComponent(SettingsMcp);
    fixture.detectChanges();
    await settle();
  }

  async function click(selector: string): Promise<void> {
    element(selector).click();
    await vi.waitFor(() => settle());
    await settle();
  }

  beforeEach(() => {
    canStoreKey = true;
    made = 0;
  });

  afterEach(() => {
    fixture.destroy();
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  async function type(name: string): Promise<void> {
    const field = element<HTMLInputElement>('#mcp-key-name');
    field.value = name;
    field.dispatchEvent(new Event('input'));
    await settle();
  }

  it('without one says so, and as an error when a key is asked for', async () => {
    await show({ enabled: true });
    expect(box().checked).toBe(false);
    expect(snippet()).not.toContain('DREY_MCP_KEY');
    expect(element('[data-mcp-keys-empty]').textContent).toContain('No keys yet');
    await click('#mcp-ask-key');
    expect(element('[data-mcp-keys-empty] .status-error').textContent).toContain('every program is refused');
    expect(element<HTMLButtonElement>('#mcp-key-add').disabled).toBe(true);
    expect(element('#mcp-key-add').title).toContain('name');
  });

  it('adds one by name and shows its configuration, the key hidden until it is shown', async () => {
    await show({ enabled: true, askKey: true, keys: [key('Cursor', '2026-12-24')] });
    expect(element('[data-mcp-key="Cursor"] .sc-desc').textContent).toContain('Last used Dec 24, 2026');
    await type('cursor');
    expect(element<HTMLButtonElement>('#mcp-key-add').disabled).toBe(true);
    await type('Claude Desktop');
    await click('#mcp-key-add');
    expect(list()).toEqual(['Cursor', 'Claude Desktop']);
    expect(element('[data-mcp-key="Claude Desktop"] .sc-desc').textContent).toContain('Never used');
    expect(element<HTMLInputElement>('#mcp-key-name').value).toBe('');
    expect(title()).toContain('Claude Desktop');
    expect(snippet()).toContain('"DREY_MCP_KEY": "\u2022');
    await click(action('Claude Desktop', 'show'));
    expect(snippet()).toContain('invented-key-1');
    await click(action('Cursor', 'show'));
    expect(title()).toContain('Cursor');
    expect(snippet()).toContain('stored-Cursor');
  });

  it('copies the configuration of the row, with its real key', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await show({ enabled: true, keys: [key('Cursor'), key('Claude Desktop')] });
    await click(action('Claude Desktop', 'copy'));
    vi.unstubAllGlobals();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('"DREY_MCP_KEY": "stored-Claude Desktop"'));
    expect(snippet()).not.toContain('stored-');
  });

  it('replaces and removes one after a question that names the program', async () => {
    await show({ enabled: true, askKey: true, keys: [key('Cursor'), key('Claude Desktop')] });
    const confirm = vi.spyOn(TestBed.inject(ConfirmDialogService), 'confirm').mockResolvedValue(false);
    await click(action('Cursor', 'remove'));
    expect(list()).toHaveLength(2);
    confirm.mockResolvedValue(true);
    await click(action('Cursor', 'renew'));
    expect(disk.mcp.keys.map((entry) => entry.key)).toEqual(['invented-key-1', 'stored-Claude Desktop']);
    await click(action('Cursor', 'remove'));
    expect(list()).toEqual(['Claude Desktop']);
    expect(confirm.mock.calls.every(([asked]) => asked.title?.includes('Cursor') && asked.message.includes('Cursor'))).toBe(true);
  });

  it('greys what cannot be done with one that cannot be read, or where none can be stored', async () => {
    canStoreKey = false;
    await show({ enabled: true, askKey: true, keys: [{ name: 'Cursor', key: '' }, key('Claude Desktop')] });
    const off = (what: string, name = 'Cursor'): boolean => element<HTMLButtonElement>(action(name, what)).disabled && element(action(name, what)).title !== '';
    expect([off('copy'), off('show'), off('renew'), off('remove')]).toEqual([true, true, true, false]);
    expect([off('copy', 'Claude Desktop'), off('renew', 'Claude Desktop')]).toEqual([false, true]);
    expect(element('[data-mcp-key="Cursor"] .status-error').textContent).toContain('cannot be read');
    expect(title()).toContain('Claude Desktop');
    expect(element<HTMLInputElement>('#mcp-key-name').disabled).toBe(true);
  });

  it('says when a change failed', async () => {
    await show({ enabled: true });
    await type('Cursor');
    canStoreKey = false;
    await click('#mcp-key-add');
    expect(list()).toEqual([]);
    expect(element('[data-setting-key="mcp.keys"] .status-error').textContent).toContain('not changed');
  });
});
