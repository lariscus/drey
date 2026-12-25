import type { MainPluginContext, MainPluginModule } from '../../../shared/plugin-api';
import { MAX_SPOKEN, type SoundChunk, type SpeakRequest, type SpeakResult } from '../shared/voice';
import { ChoiceStore } from './choice-store';
import { SpeechProgram } from './speech-program';
import { VoiceService } from './voice-service';

/** The voice plugin's main side: it alone starts the speech program, and hands its sound to the window that asked. */

function speakRequest(payload: unknown): SpeakRequest | null {
  const { id, text } = (payload ?? {}) as Partial<Record<keyof SpeakRequest, unknown>>;
  return typeof id === 'number' && typeof text === 'string' && text.trim() !== '' && text.length <= MAX_SPOKEN ? { id, text } : null;
}

/** The dialog for the program: on Windows an `.exe` alone, as nothing else starts without a shell. */
const programDialog = (ctx: MainPluginContext, windowId: number) => ({
  title: ctx.i18n.t('voice.settings.program.choose'),
  filters: process.platform === 'win32' ? [{ name: ctx.i18n.t('voice.settings.program.kind'), extensions: ['exe'] }] : [],
  windowId,
});

let service: VoiceService | null = null;

const plugin: MainPluginModule = {
  activate(ctx: MainPluginContext) {
    const voice = new VoiceService(new ChoiceStore(ctx.app.userRoot), new SpeechProgram());
    service = voice;
    ctx.ipc.handle('setup', () => voice.setup());
    ctx.ipc.handle('choose-program', async (_payload, windowId) => {
      const [program] = await ctx.app.pickFile(programDialog(ctx, windowId));
      return program === undefined ? voice.setup() : voice.choose({ program });
    });
    ctx.ipc.handle('choose-model', async (_payload, windowId) => {
      const [model] = await ctx.app.pickFile({ title: ctx.i18n.t('voice.settings.model.choose'), kind: 'folder', windowId });
      return model === undefined ? voice.setup() : voice.choose({ model });
    });
    ctx.ipc.handle('choose-voice', (payload) => (typeof payload === 'string' ? voice.choose({ voice: payload }) : voice.setup()));
    ctx.ipc.handle('choose-speed', (payload) => (typeof payload === 'number' ? voice.choose({ speed: payload }) : voice.setup()));
    ctx.ipc.handle('speak', async (payload, windowId): Promise<SpeakResult> => {
      const request = speakRequest(payload);
      if (request === null) {
        return { kind: 'failed', words: '' };
      }
      const result = await voice.speak(request.text, (samples) => ctx.ipc.emitTo(windowId, 'sound', { id: request.id, samples } satisfies SoundChunk));
      return result.kind === 'fault' ? { kind: 'failed', words: ctx.i18n.t(`voice.fault.${result.fault}`) } : result;
    });
    ctx.ipc.handle('stop', () => voice.stop());
    ctx.app.onWillQuit(() => voice.stop());
  },
  async deactivate() {
    await service?.end();
    service = null;
  },
};

export default plugin;
