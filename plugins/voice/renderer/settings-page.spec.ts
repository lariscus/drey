// @vitest-environment jsdom
/** The page with the real voice and speaker; the main side and the sound are stand-ins. */
import { afterEach, expect, it, vi } from 'vitest';
import { addTexts, fakePluginApi } from '../../../test-support/plugin-host/plugin-api';
import { installedLanguage, voiceSetup } from '../../../test-support/voice-setup';
import type { SpeakRequest } from '../shared/voice';
import texts from '../strings.en.json';
import { registerVoiceSettings } from './settings-page';
import { Speaker } from './speaker';
import { Voice } from './voice';

afterEach(() => document.body.replaceChildren());

it('speaks a sample with Try it, and the page is still what it was', async () => {
  const setup = voiceSetup({ de: installedLanguage(), en: installedLanguage() });
  const said: string[] = [];
  const invoke = vi.fn((method: string) => Promise.resolve(method === 'setup' ? setup : undefined));
  const toast = vi.fn();
  let page: { mount(body: HTMLElement): unknown } | null = null;
  const { api } = fakePluginApi({ ui: { toast, registerSettingsPage: (one) => ((page = one), () => undefined) }, backend: { invoke } });
  addTexts('voice', texts);
  const queue = { play: () => undefined, pause: () => undefined, ahead: () => 0, clear: () => undefined };
  const speak = ({ text }: SpeakRequest) => (said.push(text), Promise.resolve({ kind: 'said' as const }));
  const voice = new Voice({ speaker: (on) => new Speaker({ queue, speak, halt: () => undefined, ...on }), setup: () => Promise.resolve(setup), keep: () => undefined, tell: toast });
  registerVoiceSettings(api, voice);
  await voice.look();
  page!.mount(document.body);
  const button = document.querySelector<HTMLButtonElement>('.voice-try')!;
  button.click();
  await vi.waitFor(() => expect(said).toHaveLength(2));
  await vi.waitFor(() => expect(voice.speaking).toBe(false));
  expect(invoke).toHaveBeenCalledWith('both-try');
  expect([voice.setup, button.textContent, toast.mock.calls]).toEqual([setup, 'Try it', []]);
});
