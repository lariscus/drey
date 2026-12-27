import { net, powerMonitor } from 'electron';
import type { MainPluginContext, MainPluginModule } from '../../../shared/plugin-api';
import { LISTENING_LANGUAGES, SEND_PAUSES, type ListenAnswer } from '../shared/listening';
import { MAX_SPOKEN, type SoundChunk, type SpeakRequest, type SpeakResult } from '../shared/voice';
import { isLanguage, OWN_USES, type InstallEnd, type VoiceSetup } from '../shared/voice-setup';
import { BOTH_LIST } from './both/both-list';
import { BothReader } from './both/both-reader';
import { BothVoice } from './both/both-voice';
import { listDevices } from './both/devices';
import { checkCards } from './both/registry-cards';
import { ChoiceStore } from './choice-store';
import { FileLoader } from '../../../shared/node/file-loader';
import { webOf } from '../../../shared/node/web-request';
import { Languages } from './languages';
import { Floor } from './listening/floor';
import { heardSound, ListeningService } from './listening/listening-service';
import { Recognition } from './listening/recognition';
import { RECOGNITION_LIST } from './listening/recognition-list';
import { Recognizer } from './recognizer/recognizer';
import { startRecognizer } from './recognizer/recognizer-process';
import { FIRST_START_MS, SpeechProgram } from './speech-program';
import { Teller } from './teller';
import { unpackInThread } from './unpack/unpack-thread';
import { installableOn, VOICE_LIST } from './voice-list';
import { VoicePlaces, voiceRoot } from './voice-places';
import { VoiceService } from './voice-service';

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

interface OpenVoice {
  readonly voice: VoiceService;
  readonly languages: Languages;
  readonly recognition: Recognition;
  readonly recognizer: Recognizer;
  readonly listening: ListeningService;
  readonly both: BothReader;
  readonly floor: Floor;
  tell(): void;
}

function openVoice(ctx: MainPluginContext): OpenVoice {
  const program = new SpeechProgram();
  const recognizer = new Recognizer(startRecognizer);
  const teller = new Teller(async () => ctx.ipc.emit('setup', await voice.setup(false)));
  const changed = (): void => teller.tell();
  const askWeb = webOf(net);
  const root = voiceRoot(process.env);
  const languages = new Languages({
    list: VOICE_LIST,
    places: new VoicePlaces(root, VOICE_LIST),
    loader: new FileLoader(askWeb, VOICE_LIST.hosts),
    starts: (file, folder) => program.fits(file, folder, FIRST_START_MS),
    changed,
  });
  const recognition = new Recognition({
    list: RECOGNITION_LIST,
    root,
    loader: new FileLoader(askWeb, RECOGNITION_LIST.hosts),
    unpack: unpackInThread,
    starts: (folder) => recognizer.starts(folder),
    halt: () => recognizer.end(),
    changed,
  });
  const store = new ChoiceStore(ctx.app.userRoot);
  const listening = new ListeningService({
    recognition,
    recognizer,
    language: async () => (await store.get()).listens,
    tell: (windowId, word) => ctx.ipc.emitTo(windowId, 'heard', word),
  });
  const both = new BothReader({ store, list: BOTH_LIST, root, loader: new FileLoader(askWeb, BOTH_LIST.hosts), unpack: unpackInThread, voice: new BothVoice(), devices: (file) => listDevices(file), cards: () => checkCards(), changed });
  const voice = new VoiceService({ store, program, languages, list: VOICE_LIST, recognition, both, installable: installableOn(process.platform, process.arch) });
  const floor = new Floor((windowId) => ctx.ipc.emitTo(windowId, 'away', null));
  return { voice, languages, recognition, recognizer, listening, both, floor, tell: changed };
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
  ctx.ipc.handle('choose-listening', (payload) => {
    const listens = LISTENING_LANGUAGES.find((language) => language === payload);
    return listens === undefined ? voice.setup() : told(voice.choose({ listens }));
  });
  ctx.ipc.handle('choose-pause', (payload) => {
    const pause = SEND_PAUSES.find((seconds) => seconds === payload);
    return pause === undefined ? voice.setup() : told(voice.choose({ pause }));
  });
  ctx.ipc.handle('choose-speed', (payload) => (typeof payload === 'number' ? told(voice.choose({ speed: payload })) : voice.setup()));
}

/** One installation at a time, of a language, the voice for both or the recognition: the page offers no second one. */
const mayInstall = ({ languages, recognition, both }: OpenVoice): boolean => installableOn(process.platform, process.arch) && !languages.working && !recognition.working && !both.working;

function handleLanguages(ctx: MainPluginContext, open: OpenVoice): void {
  const { voice, languages } = open;
  ctx.ipc.handle('install', async (payload): Promise<InstallEnd> => (isLanguage(payload) && mayInstall(open) ? voice.install(payload) : 'ended'));
  ctx.ipc.handle('cancel', () => languages.cancel());
  ctx.ipc.handle('discard', async (payload): Promise<InstallEnd> => (isLanguage(payload) ? languages.discard(payload) : 'ended'));
  ctx.ipc.handle('remove', async (payload): Promise<InstallEnd> => (isLanguage(payload) ? voice.remove(payload) : 'ended'));
}

function handleBoth(ctx: MainPluginContext, open: OpenVoice): void {
  const { voice, both } = open;
  ctx.ipc.handle('prepare', (begins) => voice.prepare(begins === true));
  ctx.ipc.handle('both-try', () => both.tryAgain());
  ctx.ipc.handle('both-install', async (): Promise<InstallEnd> => (mayInstall(open) ? both.install() : 'ended'));
  ctx.ipc.handle('both-cancel', () => both.cancel());
  ctx.ipc.handle('both-discard', (): Promise<InstallEnd> => both.discard());
  ctx.ipc.handle('both-remove', (): Promise<InstallEnd> => {
    voice.stop();
    return both.remove();
  });
}

function handleListening(ctx: MainPluginContext, open: OpenVoice): void {
  const { recognition, listening, floor } = open;
  ctx.ipc.handle('listening-install', async (): Promise<InstallEnd> => (mayInstall(open) ? recognition.install() : 'ended'));
  ctx.ipc.handle('listening-cancel', () => recognition.cancel());
  ctx.ipc.handle('listening-discard', (): Promise<InstallEnd> => recognition.discard());
  ctx.ipc.handle('listening-remove', (): Promise<InstallEnd> => recognition.remove());
  ctx.ipc.handle('converse', (_payload, windowId) => floor.take(windowId));
  ctx.ipc.handle('listen', async (payload, windowId): Promise<ListenAnswer> => {
    floor.take(windowId);
    return typeof payload === 'number' ? listening.listen(payload, windowId) : { kind: 'refused', fault: 'none' };
  });
  ctx.ipc.handle('hear', (payload, windowId) => {
    const sound = heardSound(payload);
    if (sound !== null) {
      listening.hear(sound, windowId);
    }
  });
  ctx.ipc.handle('listen-finish', (payload, windowId) => (typeof payload === 'number' ? listening.finish(payload, windowId) : undefined));
}

let opened: OpenVoice | null = null;
let forget: (() => void) | null = null;

/** A locked or sleeping computer listens to nobody, and one that sleeps reads nothing. */
function watchLock(ctx: MainPluginContext, voice: VoiceService): () => void {
  const away = (): void => ctx.ipc.emit('away', null);
  powerMonitor.on('lock-screen', away);
  const sleep = (): void => {
    away();
    ctx.ipc.emit('sleep', null); // before the sentence ends: the window would ask for the next one
    void voice.sleep();
  };
  powerMonitor.on('suspend', sleep);
  return () => {
    powerMonitor.off('lock-screen', away);
    powerMonitor.off('suspend', sleep);
  };
}

const plugin: MainPluginModule = {
  activate(ctx: MainPluginContext) {
    opened = openVoice(ctx);
    const { voice, languages, recognition, recognizer, both, tell } = opened;
    handleChoices(ctx, voice, tell);
    handleLanguages(ctx, opened);
    handleListening(ctx, opened);
    handleBoth(ctx, opened);
    forget = watchLock(ctx, voice);
    void both.tidy();
    void recognition.tidy();
    ctx.ipc.handle('speak', async (payload, windowId): Promise<SpeakResult> => {
      const request = speakRequest(payload);
      if (request === null) {
        return { kind: 'failed', words: '' };
      }
      const sound = (samples: Buffer): void => ctx.ipc.emitTo(windowId, 'sound', { id: request.id, samples } satisfies SoundChunk);
      const result = await voice.speak(request.text, request.language, sound, (why) => ctx.ipc.emitTo(windowId, 'both-passed', why));
      return result.kind === 'fault' ? { kind: 'failed', words: ctx.i18n.t(`voice.fault.${result.fault}`) } : result;
    });
    ctx.ipc.handle('stop', () => voice.stop());
    ctx.app.onWillQuit(() => {
      voice.stop();
      void languages.cancel();
      void recognizer.close();
      void both.close();
      void recognition.cancel();
    });
  },
  async deactivate() {
    forget?.();
    const closing = opened;
    opened = forget = null;
    await Promise.all([closing?.recognizer.close(), closing?.voice.end(), closing?.recognition.cancel()]);
  },
};

export default plugin;
