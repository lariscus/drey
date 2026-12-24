import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { normalizeAppConfig, type AppConfig } from '../../../../shared/app-config';
import type { DreyApi, McpKeyChange } from '../../../../shared/ipc-api';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { SettingsService } from '../../services/settings.service';
import { SettingsMcp } from './settings-mcp';

describe('Settings, MCP server: the key', () => {
  let fixture: ComponentFixture<SettingsMcp>;
  let disk: AppConfig;
  let canStoreKey: boolean;
  let made: number;
  const element = <T extends HTMLElement>(selector: string): T => (fixture.nativeElement as HTMLElement).querySelector<T>(selector)!;
  const box = (): HTMLInputElement => element('#mcp-ask-key');
  const field = (): HTMLInputElement => element('#mcp-key');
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
        const key = change === 'new' || disk.mcp.key === '' ? `invented-key-${++made}` : disk.mcp.key;
        disk = { ...disk, mcp: { ...disk.mcp, askKey: change !== 'stop', key } };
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

  it('is off at first: no key in the configuration, its field and buttons greyed with a reason', async () => {
    await show({ enabled: true });
    expect(box().checked).toBe(false);
    expect(snippet()).not.toContain('DREY_MCP_KEY');
    for (const id of ['#mcp-key', '#mcp-key-show', '#mcp-key-new']) {
      expect(element<HTMLInputElement>(id).disabled).toBe(true);
      expect(element(id).title).not.toBe('');
    }
  });

  it('puts the key into the configuration, hidden until it is shown, and copies the real one', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await show({ enabled: true });
    await click('#mcp-ask-key');
    expect(box().checked).toBe(true);
    expect(field().type).toBe('password');
    expect(snippet()).toContain('"DREY_MCP_KEY": "\u2022');
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('invented-key-1');
    await click('[data-settings-section="client"] button');
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('"DREY_MCP_KEY": "invented-key-1"'));
    vi.unstubAllGlobals();
    await click('#mcp-key-show');
    expect(field().type).toBe('text');
    expect(snippet()).toContain('invented-key-1');
  });

  it('replaces the key after a question, and hides the new one', async () => {
    await show({ enabled: true, askKey: true, key: 'stored-key' });
    const confirm = vi.spyOn(TestBed.inject(ConfirmDialogService), 'confirm').mockResolvedValue(false);
    await click('#mcp-key-new');
    expect(field().value).toBe('stored-key');
    confirm.mockResolvedValue(true);
    await click('#mcp-key-show');
    await click('#mcp-key-new');
    expect(field().value).toBe('invented-key-1');
    expect(field().type).toBe('password');
  });

  it('cannot be switched on where a key cannot be stored encrypted, and says why; it can still be switched off', async () => {
    canStoreKey = false;
    await show({ enabled: true });
    expect(box().disabled).toBe(true);
    expect(box().title).toContain('encrypted');
    fixture.destroy();
    TestBed.resetTestingModule();
    await show({ enabled: true, askKey: true });
    expect(box().disabled).toBe(false);
    expect(element<HTMLButtonElement>('#mcp-key-new').disabled).toBe(true);
    expect(element('[data-setting-key="mcp.key"] .sc-desc').textContent).toContain('every program is refused');
  });

  it('goes back when the change fails', async () => {
    await show({ enabled: true });
    canStoreKey = false;
    await click('#mcp-ask-key');
    expect(box().checked).toBe(false);
    expect(element('[data-setting-key="mcp.key"] .sc-desc').textContent).toContain('not changed');
  });
});
