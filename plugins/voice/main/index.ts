import type { MainPluginContext, MainPluginModule } from '../../../shared/plugin-api';
import { MAX_SPOKEN, type SoundChunk, type SpeakRequest, type SpeakResult } from '../shared/voice';
import { isLanguage, OWN_USES, type InstallEnd, type VoiceSetup } from '../shared/voice-setup';
import { ChoiceStore } from './choice-store';
import { FileLoader } from './file-loader';
import { Languages } from './languages';
import { FIRST_START_MS, SpeechProgram } from './speech-program';
import { Teller } from './teller';
import { installableOn, VOICE_LIST } from './voice-list';
import { VoicePlaces, voiceRoot } from './voice-places';
import { VoiceService } from './voice-service';
import { askWeb } from './web-request';

/**
 * The voice plugin's main side: it alone loads the files, starts the speech program, and hands its sound to the window
 * that asked. A window names a language and a voice, never an address or a place on the disk.
 */

function speakRequest(payload: unknown): SpeakRequest | null {
  const { id, text, language } = (payload ?? {}) as Partial<Record<keyof SpeakRequest, unknown>>;
  return typeof id === 'number' && typeof text === 'string' && text.trim() !== '' && text.length <= MAX_SPOKEN && isLanguage(language) ? { id, text, language } : null;
}

/** The dialog for the program: on Windows an `.exe` alone, as nothing else starts without a shell. */
const programDialog = (ctx: MainPluginContext, windowId: number) => ({
  title: ctx.i18n.t('voice.settings.program.choose'),
  filters: process.platform === 'win32' ? [{ name: ctx.i18n.t('voice.settings.program.kind'), extensions: ['exe'] }] : [],
  windowId,
});

function openVoice(ctx: MainPluginContext): { readonly voice: VoiceService; readonly languages: Languages; tell(): void } {
  const program = new SpeechProgram();
  const teller = new Teller(async () => ctx.ipc.emit('setup', await voice.setup(false)));
  const languages = new Languages({
    list: VOICE_LIST,
    places: new VoicePlaces(voiceRoot(process.env), VOICE_LIST),
    loader: new FileLoader(askWeb, VOICE_LIST.hosts),
    starts: (file, folder) => program.fits(file, folder, FIRST_START_MS),
    changed: () => teller.tell(),
  });
  const voice = new VoiceService({ store: new ChoiceStore(ctx.app.userRoot), program, languages, list: VOICE_LIST, installable: installableOn(process.platform, process.arch) });
  return { voice, languages, tell: () => teller.tell() };
}

function handleChoices(ctx: MainPluginContext, voice: VoiceService, tell: () => void): void {
  /** Every window hears of a choice, also the one that made it: what was on its way to it may be older. */
  const told = async (setup: Promise<VoiceSetup>): Promise<VoiceSetup> => {
    const answer = await setup;
    tell();
    return answer;
  };
  ctx.ipc.handle('setup', () => voice.setup());
  ctx.ipc.handle('choose-program', async (_payload, windowId) => {
    const [program] = await ctx.app.pickFile(programDialog(ctx, windowId));
    return program === undefined ? voice.setup() : told(voice.choose({ program }));
  });
  ctx.ipc.handle('choose-model', async (_payload, windowId) => {
    const [model] = await ctx.app.pickFile({ title: ctx.i18n.t('voice.settings.model.choose'), kind: 'folder', windowId });
    return model === undefined ? voice.setup() : told(voice.choose({ model }));
  });
  ctx.ipc.handle('choose-own', (payload) => {
    const own = OWN_USES.find((use) => use === payload);
    return own === undefined ? voice.setup() : told(voice.choose({ own }));
  });
  ctx.ipc.handle('choose-voice', (payload) => {
    const { language, voice: name } = (payload ?? {}) as { language?: unknown; voice?: unknown };
    return isLanguage(language) && typeof name === 'string' ? told(voice.chooseVoice(language, name)) : voice.setup();
  });
  ctx.ipc.handle('choose-speed', (payload) => (typeof payload === 'number' ? told(voice.choose({ speed: payload })) : voice.setup()));
}

function handleLanguages(ctx: MainPluginContext, voice: VoiceService, languages: Languages): void {
  ctx.ipc.handle('install', async (payload): Promise<InstallEnd> => (isLanguage(payload) ? voice.install(payload) : 'ended'));
  ctx.ipc.handle('cancel', () => languages.cancel());
  ctx.ipc.handle('discard', async (payload): Promise<InstallEnd> => (isLanguage(payload) ? languages.discard(payload) : 'ended'));
  ctx.ipc.handle('remove', async (payload): Promise<InstallEnd> => (isLanguage(payload) ? voice.remove(payload) : 'ended'));
}

let service: VoiceService | null = null;

const plugin: MainPluginModule = {
  activate(ctx: MainPluginContext) {
    const { voice, languages, tell } = openVoice(ctx);
    service = voice;
    handleChoices(ctx, voice, tell);
    handleLanguages(ctx, voice, languages);
    ctx.ipc.handle('speak', async (payload, windowId): Promise<SpeakResult> => {
      const request = speakRequest(payload);
      if (request === null) {
        return { kind: 'failed', words: '' };
      }
      const result = await voice.speak(request.text, request.language, (samples) => ctx.ipc.emitTo(windowId, 'sound', { id: request.id, samples } satisfies SoundChunk));
      return result.kind === 'fault' ? { kind: 'failed', words: ctx.i18n.t(`voice.fault.${result.fault}`) } : result;
    });
    ctx.ipc.handle('stop', () => voice.stop());
    ctx.app.onWillQuit(() => {
      voice.stop();
      void languages.cancel();
    });
  },
  async deactivate() {
    await service?.end();
    service = null;
  },
};

export default plugin;
