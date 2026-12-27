// i18n: catalog
/** Settings → Voice: the languages to install, how they are read, the speech recognition, and the user's own files. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { SpokenLanguage } from '../shared/spoken-words.js';
import { programFaultOf, readsOwn, type InstallEnd, type VoiceSetup } from '../shared/voice-setup.js';
import { actOnBoth } from './both-row.js';
import type { LanguageAct } from './language-line.js';
import { installRecognition } from './listening-acts.js';
import { listeningCard } from './listening-card.js';
import { languagesCard } from './languages-card.js';
import { ownFilesCard, ownFilesFold } from './own-files-card.js';
import { readingCard } from './reading-card.js';
import type { Voice } from './voice.js';
import { SETTINGS_PAGE } from './voice-button.js';

export function registerVoiceSettings(api: DreyPluginApi, voice: Voice): void {
  const t = api.i18n.t.bind(api.i18n);
  /** How many of these pages are open in the window. */
  let open = 0;
  const failed = (error: unknown): void => void api.ui.toast({ text: error instanceof Error ? error.message : String(error), kind: 'error' });
  const ask = (method: string, payload?: unknown): void => void voice.look(() => api.backend.invoke(method, payload) as Promise<VoiceSetup>).catch(failed);

  /** Asks the main side for a change of the files; says so when another Drey is at it. */
  const change = async (method: LanguageAct, language: SpokenLanguage): Promise<InstallEnd> => {
    const end = (await api.backend.invoke(method, language)) as InstallEnd;
    if (end === 'busy') {
      api.ui.toast({ text: t('voice.languages.busy') });
    }
    return end;
  };
  /** When all is there it speaks a sentence, where one looks at the page, nothing else is read and no own files read this language; else a word says so. */
  const install = async (language: SpokenLanguage): Promise<void> => {
    if ((await change('install', language)) !== 'installed') {
      return;
    }
    await voice.look();
    const { setup } = voice;
    if (open > 0 && !voice.reading && setup !== null && !readsOwn(setup.own, language)) {
      voice.tryIt(language);
    } else {
      api.ui.toast({ text: t('voice.languages.done', { language: t(`voice.language.${language}`) }) });
    }
  };
  const remove = async (language: SpokenLanguage): Promise<void> => {
    const size = Math.round((voice.setup?.takes[language] ?? 0) / 1_000_000);
    const message = t('voice.languages.remove.ask', { language: t(`voice.language.${language}`), size });
    if (await api.ui.confirm({ message, confirmLabel: t('voice.languages.remove'), danger: true })) {
      voice.stop();
      await change('remove', language);
    }
  };
  const act = (what: LanguageAct, language: SpokenLanguage): void => {
    const done = what === 'remove' ? remove(language) : what === 'cancel' ? api.backend.invoke(what, language) : what === 'discard' ? change(what, language) : install(language);
    void done.catch(failed);
  };

  api.ui.registerSettingsPage({
    id: SETTINGS_PAGE,
    label: t('voice.settings.label'),
    hint: t('voice.settings.hint'),
    description: t('voice.settings.description'),
    entries: [
      { key: 'voice.de', label: t('voice.language.de') },
      { key: 'voice.en', label: t('voice.language.en') },
      { key: 'voice.both', label: t('voice.both') },
      { key: 'voice.voice.de', label: t('voice.reading.de') },
      { key: 'voice.voice.en', label: t('voice.reading.en') },
      { key: 'voice.speed', label: t('voice.settings.speed') },
      { key: 'voice.listening', label: t('voice.listening.recognition') },
      { key: 'voice.listening.language', label: t('voice.listening.language') },
      { key: 'voice.listening.pause', label: t('voice.listening.pause') },
      { key: 'voice.own-files', label: t('voice.own') },
    ],
    mount: (body) => {
      open += 1;
      const close = mountPage(api, voice, body, { ask, act, actBoth: (what) => void actOnBoth(api, voice, what, () => open > 0).catch(failed), listen: (what) => void installRecognition(api, voice, what).catch(failed) });
      return () => {
        open -= 1;
        close();
      };
    },
  });
}

interface Acts {
  ask(method: string, payload?: unknown): void;
  act(what: LanguageAct, language: SpokenLanguage): void;
  actBoth(what: LanguageAct): void;
  listen(what: LanguageAct): void;
}

/** Draws a card anew only when what it shows is another: a list that is open stays open while the other card counts. */
function mountPage(api: DreyPluginApi, voice: Voice, body: HTMLElement, { ask, act, actBoth, listen }: Acts): () => void {
  const page = document.createElement('div');
  page.className = 'voice-page';
  page.hidden = true;
  const reading = document.createElement('div');
  const own = document.createElement('div');
  const languages = languagesCard(api, act, actBoth);
  const listening = listeningCard(api, ask, listen);
  let unfolded: boolean | null = null;
  const fold = ownFilesFold(api, () => {
    unfolded = own.hidden !== false;
    show();
  });
  fold.element.dataset['settingKey'] = 'voice.own-files';
  page.append(languages.element, reading, listening.element, fold.element, own);
  body.append(page);

  let drawn = '';
  let follow = (): void => undefined;
  const show = (): void => {
    const { setup } = voice;
    if (setup === null) {
      return;
    }
    page.hidden = false;
    languages.show(setup);
    listening.show(setup);
    // Open where own files are in use, until the user folds it.
    unfolded ??= setup.own !== 'none' ? true : null;
    own.hidden = unfolded !== true;
    fold.show(!own.hidden);
    const { de, en } = setup.languages;
    const now = JSON.stringify([de.choices, de.voice, programFaultOf(de), en.choices, en.voice, programFaultOf(en), setup.speed, setup.own, setup.ownFault, setup.program, setup.model]);
    if (now !== drawn) {
      drawn = now;
      const card = readingCard(api, voice, setup, ask);
      reading.replaceChildren(card.element);
      follow = card.follow;
      own.replaceChildren(ownFilesCard(api, setup, ask));
    }
    follow();
  };
  show();
  const off = voice.subscribe(show);
  void voice.look().catch(() => undefined); // what was missing may be there now
  return () => {
    off();
    page.remove();
  };
}
