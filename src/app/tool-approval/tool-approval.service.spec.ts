import { withConfigChange, type ConfigChange } from '../../../shared/config/config-change';
import { TestBed } from '@angular/core/testing';
import { AppConfig, DEFAULT_APP_CONFIG } from '../../../shared/app-config';
import { DreyApi, ToolApprovalRequest } from '../../../shared/ipc-api';
import { SettingsService } from '../services/settings.service';
import { ToolApprovalService } from './tool-approval.service';

/** The external tool approval queue (milestone 63, ADR-0063). */
describe('ToolApprovalService', () => {
  let service: ToolApprovalService;
  let settings: SettingsService;
  let decisions: Array<{ id: number; approved: boolean }>;
  let stored: AppConfig;
  let shown: number[];

  const request = (id: number, source: string): ToolApprovalRequest => ({
    id,
    source,
    sourceName: source,
    tool: 't',
    args: {},
  });

  beforeEach(async () => {
    decisions = [];
    shown = [];
    stored = structuredClone(DEFAULT_APP_CONFIG);
    stored.tools.servers = [
      {
        id: 'brave',
        name: 'Brave',
        enabled: true,
        approval: 'ask',
        transport: { kind: 'http', url: 'https://x/mcp', headers: {} },
      },
    ];
    const api: Partial<DreyApi> = {
      getConfig: () => Promise.resolve(structuredClone(stored)),
      changeConfig: (change: ConfigChange) => {
        stored = withConfigChange(stored, change);
        return Promise.resolve(structuredClone(stored));
      },
      toolApprovalShown: (id: number) => Promise.resolve(void shown.push(id)),
      resolveToolApproval: (id: number, approved: boolean) => {
        decisions.push({ id, approved });
        return Promise.resolve();
      },
    };
    window.dreyApi = api as DreyApi;
    settings = TestBed.inject(SettingsService);
    await settings.load();
    service = TestBed.inject(ToolApprovalService);
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  it('keeps the name he read with Always allow for a tool of a plugin', async () => {
    service.enqueue({ ...request(1, 'ability:garden/garden_look'), sourceName: 'Garden: Look at the beds', names: { tool: 'Look at the beds', plugin: 'Garden' } });
    await service.answer('always');
    expect(stored.tools.abilities).toEqual({ 'garden/garden_look': { approval: 'allow', tool: 'Look at the beds', plugin: 'Garden' } });
  });

  it('asks one call at a time, in order', async () => {
    service.enqueue(request(1, 'brave'));
    service.enqueue(request(2, 'web'));
    expect(service.pending()?.id).toBe(1);
    expect(service.waiting()).toBe(1);

    await service.answer('allow');
    expect(service.pending()?.id).toBe(2);
    await service.answer('deny');
    expect(service.pending()).toBeNull();
    expect(decisions).toEqual([
      { id: 1, approved: true },
      { id: 2, approved: false },
    ]);
  });

  it('says of each question when he sees it', async () => {
    service.enqueue(request(1, 'brave'));
    service.enqueue(request(2, 'web'));
    expect(shown).toEqual([1]);
    await service.answer('allow');
    expect(shown).toEqual([1, 2]);
  });

  it('a question main takes back goes, the one asked now or one behind it, and is not answered', () => {
    service.enqueue(request(1, 'brave'));
    service.enqueue(request(2, 'web'));
    service.enqueue(request(3, 'web'));
    service.withdraw(2);
    expect([service.pending()?.id, service.waiting()]).toEqual([1, 1]);
    service.withdraw(1);
    expect([service.pending()?.id, service.waiting()]).toEqual([3, 0]);
    service.withdraw(9);
    expect(service.pending()?.id).toBe(3);
    expect(decisions).toEqual([]);
  });

  it('"Always allow" persists the source rule and answers its waiting calls too', async () => {
    service.enqueue(request(1, 'brave'));
    service.enqueue(request(2, 'web'));
    service.enqueue(request(3, 'brave'));

    await service.answer('always');
    expect(stored.tools.servers[0].approval).toBe('allow');
    expect(stored.tools.webFetch.approval).toBe('ask');
    expect(decisions).toEqual([
      { id: 1, approved: true },
      { id: 3, approved: true },
    ]);
    expect(service.pending()?.id).toBe(2);

    await service.answer('always');
    expect(stored.tools.webFetch.approval).toBe('allow');
  });

  it('"Always allow" on a web search sets the search rule, not the fetch rule', async () => {
    service.enqueue(request(1, 'web_search'));

    await service.answer('always');
    expect(stored.tools.webSearch.approval).toBe('allow');
    expect(stored.tools.webFetch.approval).toBe('ask');
  });
});
