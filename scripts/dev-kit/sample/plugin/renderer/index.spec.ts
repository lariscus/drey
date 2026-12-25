// @vitest-environment jsdom
import type { ActiveDocument, PluginWidgetContrib } from '@drey/plugin-sdk/renderer';
import { addTexts, fakePluginApi } from '@drey/ui/testing';
import { expect, it, vi } from 'vitest';
import texts from '../strings.en.json';
import plugin from './index';

it('lists the web links of the open note, follows it, opens one and copies them', async () => {
  addTexts('weblinks', texts);
  let buffer = '## Sources\n\nhttps://example.org/a';
  const opened: string[] = [];
  const said: string[] = [];
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const host = fakePluginApi({
    documents: { active: () => ({ buffer }) as ActiveDocument },
    ui: { toast: ({ text }) => (said.push(text), () => undefined) },
    links: { openExternal: (url) => Promise.resolve(void opened.push(url)) },
  });
  await plugin.activate(host.api);
  const widget = host.registered[0]?.args[0] as PluginWidgetContrib;
  widget.mount(document.body);
  expect(document.body.textContent).toBe('example.org/aSourcesCopy all addresses');
  document.querySelector('button')?.click();
  expect(opened).toEqual(['https://example.org/a']);
  document.querySelector<HTMLButtonElement>('.btn')?.click();
  await vi.waitFor(() => expect(said).toEqual(['1 address copied']));
  expect(writeText).toHaveBeenCalledWith('https://example.org/a');
  buffer = 'no address here';
  const listening = host.registered.find(({ member }) => member === 'documents.onChange');
  (listening?.args[0] as () => void)();
  expect(document.body.textContent).toBe('No web links in this note');
});
