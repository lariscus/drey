import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { NewPluginLook, NewPluginProgress, NewPluginResult } from '../../../shared/ipc-api';
import { NewPluginDialog } from './new-plugin-dialog';
import { NewPluginService } from './new-plugin.service';
import { WorkspaceService } from './workspace.service';

describe('NewPluginDialog', () => {
  let fixture: ComponentFixture<NewPluginDialog>;
  let plugin: NewPluginService;
  let look: (name: string, parent: string | null) => NewPluginLook;
  let end: (result: NewPluginResult) => void;
  let tell: (progress: NewPluginProgress) => void;
  const api = { lookAtNewPlugin: vi.fn(), createPlugin: vi.fn(), stopNewPlugin: vi.fn(), onNewPluginProgress: vi.fn() };
  const q = <T extends HTMLElement>(selector: string): T => (fixture.nativeElement as HTMLElement).querySelector(selector) as T;
  const line = (): string => q('[data-hint="state"]')?.textContent?.trim() ?? '';
  const disabled = (): boolean => q('[data-action="create"]').getAttribute('aria-disabled') === 'true';
  const settle = async (): Promise<void> => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(200);
    fixture.detectChanges();
  };
  const type = async (name: string): Promise<void> => {
    const input = q<HTMLInputElement>('[data-field="name"]');
    input.value = name;
    input.dispatchEvent(new Event('input'));
    await settle();
  };
  const press = async (action: string): Promise<void> => {
    q(`[data-action="${action}"]`).click();
    await settle();
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    look = (name, parent) => ({ folder: `${parent ?? 'E:\\Drey'}\\${name}`, problem: null, download: 0 });
    vi.clearAllMocks();
    api.lookAtNewPlugin.mockImplementation((name: string, parent: string | null) => Promise.resolve(look(name, parent)));
    api.createPlugin.mockImplementation(() => new Promise((resolve) => (end = resolve)));
    api.onNewPluginProgress.mockImplementation((listener: typeof tell) => ((tell = listener), () => undefined));
    api.stopNewPlugin.mockResolvedValue(undefined);
    (window as { dreyApi?: unknown }).dreyApi = api;
    TestBed.configureTestingModule({ imports: [NewPluginDialog] });
    vi.spyOn(TestBed.inject(WorkspaceService), 'switchTo').mockResolvedValue(undefined as never);
    plugin = TestBed.inject(NewPluginService);
    fixture = TestBed.createComponent(NewPluginDialog);
    plugin.open.set(true);
    await settle();
  });
  afterEach(() => {
    vi.useRealTimers();
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  it('asks only for a name, whose folder follows it', async () => {
    expect([q('[role="dialog"]').querySelectorAll('input, textarea, select').length, disabled(), line()]).toEqual([1, true, '']);
    await type('Revisit');
    expect([q('[data-field="location"]').textContent?.trim(), disabled(), line()]).toEqual(['E:\\Drey\\Revisit', false, '']);
    vi.spyOn(TestBed.inject(WorkspaceService), 'pickFolder').mockResolvedValue('D:\\Mine');
    await press('change-location');
    expect(q('[data-field="location"]').textContent?.trim()).toBe('D:\\Mine\\Revisit');
  });

  it('says what is fetched only while something is missing, and why a name does not go', async () => {
    look = () => ({ folder: '', problem: null, download: 273_700_000 });
    await type('Revisit');
    expect(line()).toBe('Downloads the build tools once, about 274 MB.');
    look = () => ({ folder: '', problem: 'The workspace Revisit has this name.', download: 0 });
    await type('Revisit!');
    expect([line(), disabled()]).toEqual(['The workspace Revisit has this name.', true]);
    await press('create');
    expect(api.createPlugin).not.toHaveBeenCalled();
  });

  it('shows in the same line how far it is, then opens the workspace', async () => {
    look = () => ({ folder: '', problem: null, download: 274_000_000 });
    await type('Revisit');
    await press('create');
    tell({ loaded: 120_000_000, total: 274_000_000 });
    await settle();
    expect([line(), disabled()]).toEqual(['Downloading, 120 of 274 MB', true]);
    tell({ loaded: 274_000_000, total: 274_000_000 });
    await settle();
    expect(line()).toBe('Creating the project…');
    end({ status: 'made', workspaceId: 'revisit' });
    await settle();
    expect(TestBed.inject(WorkspaceService).switchTo).toHaveBeenCalledWith('revisit', true);
    expect(plugin.open()).toBe(false);
  });

  it('stays until a stop is through, and a click beside it stops nothing', async () => {
    await type('Revisit');
    await press('create');
    q('.backdrop').click();
    expect(api.stopNewPlugin).not.toHaveBeenCalled();
    await press('cancel');
    expect([api.stopNewPlugin.mock.calls.length, line(), plugin.open()]).toEqual([1, 'Stopping…', true]);
    end({ status: 'stopped' });
    await settle();
    expect(plugin.open()).toBe(false);
  });

  it('does not open the workspace when Cancel met the answer', async () => {
    await type('Revisit');
    await press('create');
    await press('cancel');
    end({ status: 'made', workspaceId: 'revisit' });
    await settle();
    expect(TestBed.inject(WorkspaceService).switchTo).not.toHaveBeenCalled();
    expect(plugin.open()).toBe(false);
  });

  it('says why when the question itself fails', async () => {
    api.lookAtNewPlugin.mockRejectedValue(new Error("Error invoking remote method 'new-plugin:look': Error: The kit cannot be read."));
    await type('Revisit');
    expect([line(), disabled()]).toEqual(['The kit cannot be read.', true]);
  });

  it('says why it failed and keeps the name for another try', async () => {
    await type('Revisit');
    await press('create');
    end({ status: 'failed', message: 'The drive is full.' });
    await settle();
    expect([line(), q<HTMLInputElement>('[data-field="name"]').value, disabled()]).toEqual(['The drive is full.', 'Revisit', false]);
  });
});
