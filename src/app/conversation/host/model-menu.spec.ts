// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { ConversationModels, DreyPluginApi, ModelChoice } from '../../../../shared/plugin-api/renderer';
import { effortRows, modelLabel, modelRows, openModelMenu, type ModelMenuHost } from './model-menu';

const WORDS: Record<string, string> = {
  'conversation.composer.target_model': "{name}'s model",
  'conversation.composer.model_picker': 'Model',
  'conversation.composer.model_picker_of': 'Model · {source}',
  'conversation.composer.model_refused': 'The model was not changed',
  'conversation.composer.model_with_effort': '{model} · {effort}',
  'conversation.composer.no_model': 'No model set',
};

function fakeApi() {
  const messages: { message: string; title?: string }[] = [];
  const holdOverlay = vi.fn(() => () => undefined);
  const api = {
    i18n: { t: (key: string, params?: Record<string, string>) => (WORDS[key] ?? key).replace(/\{(\w+)\}/g, (_all, name: string) => params?.[name] ?? '') },
    ui: { holdOverlay, showMessage: async (message: string, title?: string) => void messages.push({ message, title }) },
  } as unknown as DreyPluginApi;
  return { api, messages, holdOverlay };
}

function host(picks: ModelChoice[], refuse: string | null = null): ModelMenuHost & { picked(): void; count: number } {
  const value = {
    name: 'Ben',
    count: 0,
    choose: async (choice: ModelChoice) => {
      picks.push(choice);
      if (refuse !== null) {
        throw new Error(refuse);
      }
    },
    picked: () => void value.count++,
  };
  return value;
}

const MODELS: ConversationModels = { default: { label: 'opus' }, options: [{ id: 'claude-code/opus', label: 'opus' }, { id: 'claude-code/sonnet', label: 'sonnet' }], selected: null };
const EFFORT: ConversationModels = { ...MODELS, effort: { options: [{ id: 'low', label: 'Low' }, { id: 'high', label: 'High' }], selected: 'high' } };
const ASSISTANT: ConversationModels = { options: [{ id: 'qwen3', label: 'qwen3' }, { id: 'gemma', label: 'gemma' }], selected: 'gemma', typed: true, source: 'LM Studio (local)' };

function anchor(): HTMLElement {
  const button = document.createElement('button');
  document.body.appendChild(button);
  return button;
}
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.assistant-picker-row')];
const labels = (): (string | null | undefined)[] => rows().map((row) => row.querySelector('.model-row-label')?.textContent);

afterEach(() => {
  document.body.textContent = '';
});

describe('the one model and effort menu (req-880; req-400, req-873)', () => {
  it("names the pick on the button, else the responder's own model, else \"<name>'s model\", else no model", () => {
    const { api } = fakeApi();
    expect(modelLabel(api, 'Ben', MODELS)).toBe('opus');
    expect(modelLabel(api, 'Ben', { ...MODELS, selected: 'claude-code/sonnet' })).toBe('sonnet');
    expect(modelLabel(api, 'Ben', { ...MODELS, default: { label: '' } })).toBe("Ben's model");
    expect(modelLabel(api, '', { options: [], selected: null })).toBe('No model set');
    expect(modelLabel(api, '', { options: [], selected: 'typed-by-hand' })).toBe('typed-by-hand');
    expect(modelLabel(api, 'Ben', EFFORT)).toBe('opus · High');
  });

  it("lists \"<name>'s model\" first where the responder has one, the pick checked; Escape closes", () => {
    const { api } = fakeApi();
    expect(modelRows(api, 'Ben', MODELS).map((row) => [row.id, row.label, row.detail])).toEqual([
      [null, "Ben's model", 'opus'],
      ['claude-code/opus', 'opus', 'claude-code/opus'],
      ['claude-code/sonnet', 'sonnet', 'claude-code/sonnet'],
    ]);
    openModelMenu(api, anchor(), host([]), { ...MODELS, selected: 'claude-code/sonnet' });
    expect(labels()).toEqual(["Ben's model", 'opus', 'sonnet']);
    expect(rows().map((row) => row.classList.contains('current'))).toEqual([false, false, true]);
    const menu = document.querySelector('.assistant-model-menu');
    expect(menu?.classList.contains('assistant-anchored')).toBe(true);
    expect(document.querySelector('.assistant-picker-head')?.textContent).toBe('Model');
    menu?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.assistant-model-menu')).toBeNull();
  });

  it('a click picks and closes; the default row picks null; the current row picks nothing', async () => {
    const { api } = fakeApi();
    const picks: ModelChoice[] = [];
    const to = host(picks);
    openModelMenu(api, anchor(), to, MODELS);
    rows()[2]!.click();
    await settle();
    expect(picks).toEqual([{ model: 'claude-code/sonnet' }]);
    expect(to.count).toBe(1);
    expect(document.querySelector('.assistant-menu-backdrop')).toBeNull();
    openModelMenu(api, anchor(), to, { ...MODELS, selected: 'claude-code/sonnet' });
    rows()[0]!.click();
    await settle();
    openModelMenu(api, anchor(), to, MODELS);
    rows()[0]!.click();
    await settle();
    expect(picks).toEqual([{ model: 'claude-code/sonnet' }, { model: null }]);
  });

  it('shows a refusal with its reason', async () => {
    const { api, messages, holdOverlay } = fakeApi();
    openModelMenu(api, anchor(), host([], 'Ben is still answering'), MODELS);
    expect(holdOverlay).toHaveBeenCalledWith(document.querySelector('.assistant-anchored'));
    rows()[1]!.click();
    await settle();
    expect(messages).toEqual([{ message: 'Ben is still answering', title: 'The model was not changed' }]);
  });

  it('draws the effort section, Default first, the kept level checked; a click sets the effort', async () => {
    const { api } = fakeApi();
    const picks: ModelChoice[] = [];
    openModelMenu(api, anchor(), host(picks), EFFORT);
    const sections = [...document.querySelectorAll('.assistant-model-section')];
    expect(sections).toHaveLength(2);
    const effortRows = [...sections[1]!.querySelectorAll<HTMLElement>('.assistant-picker-row')];
    expect(effortRows.map((row) => row.querySelector('.model-row-label')?.textContent)).toEqual(['conversation.composer.effort_default', 'Low', 'High']);
    expect(effortRows.map((row) => row.classList.contains('current'))).toEqual([false, false, true]);
    effortRows[1]!.click();
    await settle();
    expect(picks).toEqual([{ effort: 'low' }]);
  });

  it('says on the Default row which level it stands for, where the responder names it', () => {
    const { api } = fakeApi();
    const [first, ...levels] = effortRows(api, { ...EFFORT, effort: { ...EFFORT.effort!, default: 'Medium' } });
    expect(first).toMatchObject({ id: null, detail: 'Medium' });
    expect(levels.map((row) => row.detail)).toEqual(['', '']);
    expect(effortRows(api, EFFORT)[0]?.detail).toBe('');
  });

  it('the profiles stand over the models, and the button says the profile and only what was picked beside it', async () => {
    const { api } = fakeApi();
    const picks: ModelChoice[] = [];
    const two: ConversationModels = { ...EFFORT, effort: { ...EFFORT.effort!, selected: null }, profiles: { options: [{ id: 'pia', label: 'Pia' }, { id: 'p2', label: 'Proofreader' }], selected: 'p2', default: 'pia' } };
    expect(modelLabel(api, 'Ben', two)).toBe('Proofreader');
    expect(modelLabel(api, 'Ben', { ...two, selected: 'claude-code/sonnet' })).toBe('Proofreader · sonnet');
    openModelMenu(api, anchor(), host(picks), two);
    expect(labels().slice(0, 3)).toEqual(['Pia', 'Proofreader', "Proofreader's model"]);
    expect(rows().filter((row) => row.classList.contains('current')).map((row) => row.querySelector('.model-row-label')?.textContent)).toEqual(['Proofreader', "Proofreader's model", 'conversation.composer.effort_default']);
    rows()[0]!.click();
    await settle();
    expect(picks).toEqual([{ profile: 'pia' }]);
  });

  it('a deleted profile stands greyed with its reason, and only another one can be picked', async () => {
    const { api } = fakeApi();
    const picks: ModelChoice[] = [];
    const gone: ConversationModels = { options: [], selected: null, profiles: { options: [{ id: 'p2', label: 'Deleted profile', unavailable: 'It was deleted.' }, { id: 'pia', label: 'Pia' }], selected: 'p2', default: 'pia' } };
    expect(modelLabel(api, 'Ben', gone)).toBe('Deleted profile');
    openModelMenu(api, anchor(), host(picks), gone);
    expect(labels()).toEqual(['Deleted profile', 'Pia']);
    expect([rows()[0]!.textContent, rows()[0]!.getAttribute('aria-disabled')]).toEqual([expect.stringContaining('It was deleted.'), 'true']);
    expect(document.querySelector<HTMLElement>('.assistant-model-menu > .assistant-picker-head')!.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('.assistant-model-menu > .assistant-picker-body')!.hidden).toBe(true);
    rows()[0]!.click();
    rows()[1]!.click();
    await settle();
    expect(picks).toEqual([{ profile: 'pia' }]);
  });

  it("the Assistant's menu: its provider as the head, no own-model row, a filter and a typed id", async () => {
    const { api } = fakeApi();
    const picks: ModelChoice[] = [];
    openModelMenu(api, anchor(), host(picks), ASSISTANT);
    expect(document.querySelector('.assistant-picker-head')?.textContent).toBe('Model · LM Studio (local)');
    expect(labels()).toEqual(['qwen3', 'gemma']);
    const [filter, typed] = [...document.querySelectorAll<HTMLInputElement>('.assistant-picker-input')];
    filter!.value = 'qw';
    filter!.dispatchEvent(new Event('input'));
    expect(labels()).toEqual(['qwen3']);
    expect(typed!.value).toBe('gemma');
    typed!.value = ' llama-3 ';
    typed!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(picks).toEqual([{ model: 'llama-3' }]);
  });

  it('opens on what is kept and shows the lists read anew; an empty list says to type the id', () => {
    const { api } = fakeApi();
    const menu = openModelMenu(api, anchor(), host([]), { options: [], selected: null, typed: true });
    expect(document.querySelector('.assistant-picker-empty')?.textContent).toBe('conversation.composer.model_none_listed');
    menu.update({ ...ASSISTANT, note: 'The provider did not answer' });
    expect(labels()).toEqual(['qwen3', 'gemma']);
    expect(document.querySelector('.assistant-picker-note')?.textContent).toBe('The provider did not answer');
  });

  it('lists read anew leave the id he is typing alone', async () => {
    const { api } = fakeApi();
    const picks: ModelChoice[] = [];
    const menu = openModelMenu(api, anchor(), host(picks), ASSISTANT);
    const field = document.querySelector<HTMLInputElement>('.assistant-picker-hand input')!;
    field.focus();
    field.value = 'my-model';
    menu.update(ASSISTANT);
    expect(document.activeElement).toBe(field);
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(picks).toEqual([{ model: 'my-model' }]);
  });

  it('greys what cannot be picked and says why; the field stays empty for a model with a name of its own', async () => {
    const { api } = fakeApi();
    const picks: ModelChoice[] = [];
    const none = 'It has no levels.';
    openModelMenu(api, anchor(), host(picks), {
      options: [{ id: 'plugin:c/a', label: 'A · C', detail: 'work', lacks: ['No PDF files: too old'] }, { id: 'plugin:c/b', label: 'B · C', detail: '', unavailable: 'Not signed in.' }],
      selected: 'plugin:c/a',
      typed: true,
      effort: { options: [{ id: 'low', label: 'Low' }], selected: null, unavailable: none },
    });
    await settle();
    const [a, b, , low] = rows();
    expect(a!.textContent).toBe('A · CworkNo PDF files: too old');
    expect([b!.getAttribute('aria-disabled'), b!.title, b!.querySelector('.model-row-lack')?.textContent]).toEqual(['true', 'Not signed in.', 'Not signed in.']);
    expect([low!.getAttribute('aria-disabled'), low!.title]).toEqual(['true', none]);
    expect([...document.querySelectorAll('.assistant-model-why')].map((note) => note.textContent)).toEqual([none]);
    expect(document.querySelector<HTMLInputElement>('.assistant-picker-hand input')!.value).toBe('');
    b!.click();
    low!.click();
    await settle();
    expect(picks).toEqual([]);
    expect(rows()).toHaveLength(4);
  });
});
