// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { ConversationScreen, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { translate } from '../../../test-support/plugin-catalogs';
import { voiceSetup } from '../../../test-support/voice-setup';
import type { BothSetup } from '../shared/voice-setup';
import type { Voice } from './voice';
import { voiceButton } from './voice-button';

it('tells that an answer comes before the voice reads its first sentence', () => {
  const heard: string[] = [];
  const api = { i18n: { t: (key: string) => key }, ui: { icon: () => document.createElement('i') }, commands: {} } as unknown as DreyPluginApi;
  const voice = { setup: null, reading: false, on: true, subscribe: () => () => undefined, hear: () => heard.push('read'), leave: () => undefined } as unknown as Voice;
  const screen = { answer: () => ({ no: 1, text: 'Eins. Z', state: 'writing' }), onChange: () => () => undefined } as unknown as ConversationScreen;
  voiceButton(api, voice, { hear: () => heard.push('prepare') })(document.createElement('div'), screen);
  expect(heard).toEqual(['prepare', 'read']);
});

it('says how far the voice for both languages is while nothing else is there', () => {
  const both = { state: 'loading', have: 39, total: 100 } as BothSetup;
  const api = { i18n: { t: translate }, ui: { icon: () => document.createElement('i') }, commands: {} } as unknown as DreyPluginApi;
  const voice = { setup: voiceSetup({}, { both }), reading: false, on: false, subscribe: () => () => undefined, hear: () => undefined, leave: () => undefined } as unknown as Voice;
  const host = document.createElement('div');
  voiceButton(api, voice, { hear: () => undefined })(host, { answer: () => null, onChange: () => () => undefined } as unknown as ConversationScreen);
  expect(host.querySelector('button')!.title).toBe('Read answers aloud: The voice is being downloaded, 39 %. Click to open the settings.');
});
