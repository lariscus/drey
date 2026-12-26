import { TestBed } from '@angular/core/testing';
import { normalizeAppConfig } from '../../../shared/app-config';
import type { DreyApi } from '../../../shared/ipc-api';
import { sameAuthor } from '../../../shared/review';
import { CONVERSATION_PANEL } from '../conversation';
import { WidgetRegistryService } from '../dock';
import { ConversationTargetsService } from '../plugin-host';
import { AssistantNameService } from './assistant-name.service';
import { CommentAuthorService } from './comment-author.service';
import { SettingsService } from './settings.service';

describe('the assistant’s name in the window', () => {
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  it('titles the panel, and a changed one shows at once', async () => {
    localStorage.clear();
    let name = 'Fennek';
    const listeners: (() => void)[] = [];
    window.dreyApi = {
      getConfig: () => Promise.resolve(normalizeAppConfig({ assistant: { name, formerNames: ['Kiko', 'max'] } })),
      reviewAuthor: () => Promise.resolve('max'),
      onConfigChanged: (listener: () => void) => void listeners.push(listener),
    } as unknown as DreyApi;
    const settings = TestBed.inject(SettingsService);
    await settings.load();
    TestBed.inject(AssistantNameService);
    await TestBed.inject(CommentAuthorService).ready;
    const widgets = TestBed.inject(WidgetRegistryService);
    let told = 0;
    TestBed.inject(ConversationTargetsService).onTargetsChange(() => told++);
    TestBed.tick();
    expect(widgets.titleOf(CONVERSATION_PANEL)).toBe('Fennek');
    expect([sameAuthor('Kiko', 'Fennek'), sameAuthor('max', 'Fennek')]).toEqual([true, false]);
    const before = told;
    name = 'Juno';
    listeners.forEach((listener) => listener());
    await vi.waitFor(() => expect(settings.config()?.assistant.name).toBe('Juno'));
    TestBed.tick();
    expect([widgets.titleOf(CONVERSATION_PANEL), told > before]).toEqual(['Juno', true]);
    name = 'Max';
    listeners.forEach((listener) => listener());
    await vi.waitFor(() => expect(settings.config()?.assistant.name).toBe('Max'));
    TestBed.tick();
    expect([widgets.titleOf(CONVERSATION_PANEL), sameAuthor('max', 'Assistant')]).toEqual(['Assistant', false]);
  });
});
