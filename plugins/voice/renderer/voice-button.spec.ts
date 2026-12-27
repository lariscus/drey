// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { ConversationScreen, DreyPluginApi } from '../../../shared/plugin-api/renderer';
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
