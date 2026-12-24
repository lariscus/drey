// @vitest-environment jsdom
import type { ActiveDocument, PluginWidgetContrib } from '@drey/plugin-sdk/renderer';
import { addTexts, fakePluginApi } from '@drey/ui/testing';
import { expect, it } from 'vitest';
import texts from '../strings.en.json';
import plugin from './index';

it('draws the counts of the open note and follows it', async () => {
  addTexts('wordcount', texts);
  let buffer = '# One\n\ntwo';
  const host = fakePluginApi({ documents: { active: () => ({ buffer }) as ActiveDocument } });
  await plugin.activate(host.api);
  const widget = host.registered[0]?.args[0] as PluginWidgetContrib;
  widget.mount(document.body);
  expect(document.body.textContent).toBe('2 words under 1 heading');
  buffer = 'one';
  const listening = host.registered.find(({ member }) => member === 'documents.onChange');
  (listening?.args[0] as () => void)();
  expect(document.body.textContent).toBe('1 word under 0 headings');
});
