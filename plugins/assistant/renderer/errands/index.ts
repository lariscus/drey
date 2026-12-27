/** Errands wired to the SDK (ADR-0176): the marks in the text, the menu in the note's head, and the one chat that does them. */
import type { DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import { errandNames } from '../../../../shared/errands/find';
import type { ErrandPlace } from '../../../../shared/errands/place';
import { isAutoSavePath } from '../../../../shared/structural-folders';
import type { ChatTarget } from '../chat-target.js';
import { docKeyOf, noteTitleOf } from '../work.js';
import { createErrandMarks } from './errand-marks.js';
import { ErrandMenu } from './errand-menu.js';
import { ErrandRunner } from './errand-runner.js';
import { LONG_NOTE, OpenErrands, PAUSE_MS } from './open-errands.js';

export interface ErrandDeps {
  readonly api: DreyPluginApi;
  readonly chat: Pick<ChatTarget, 'runErrand'>;
  readonly chatsDir: () => string;
}

const keyOf = ({ vaultId, path }: { readonly vaultId: string | null; readonly path: string }): string => docKeyOf(vaultId, path);

export function registerErrands({ api, chat, chatsDir }: ErrandDeps): OpenErrands {
  const errands = new OpenErrands({
    documents: () => api.documents.list(),
    llmEnabled: () => api.llm.enabled(),
    treeOf: (text) => api.editor.markdownTree(text),
    ownNote: (path) => isAutoSavePath(path, chatsDir()),
  });
  /** What main said of a note's folder; a note nobody asked about yet counts as one with text from others. */
  const foreign = new Map<string, boolean>();
  const ask = async (note: { readonly vaultId: string; readonly path: string }): Promise<boolean> => {
    const answer = (await api.backend.invoke('chat:errandPlace', { vaultId: note.vaultId, path: note.path }).catch(() => null)) as { foreign?: unknown } | null;
    const found = answer?.foreign !== false;
    if (foreign.get(keyOf(note)) !== found) {
      foreign.set(keyOf(note), found);
      menu.refresh();
    }
    return found;
  };

  const start = (places: readonly ErrandPlace[]): void => void runner.start(places);
  const marks = createErrandMarks(api, errands, (place) => start([place]));
  const menu = new ErrandMenu(errands, {
    t: (key) => api.i18n.t(key),
    setMenu: (vaultId, path, one) => api.editor.setMetaBarMenu(vaultId, path, one),
    foreign: (note) => foreign.get(keyOf(note)) !== false,
    start,
  });
  const redraw = (): void => {
    marks.redraw();
    menu.refresh();
  };
  const runner = new ErrandRunner(errands, {
    foreign: ask,
    confirm: ({ line, path }) =>
      api.ui.confirm({
        title: api.i18n.t('assistant.errand.confirm_title'),
        message: api.i18n.t('assistant.errand.confirm', { note: path, line: line.trim() }),
        confirmLabel: api.i18n.t('assistant.errand.confirm_start'),
      }),
    changed: ({ vaultId, path, line }) => {
      api.ui.toast({ text: api.i18n.t('assistant.errand.changed'), kind: 'error' });
      const lines = errands.docAt(path, vaultId)?.buffer.split('\n') ?? [];
      const at = lines.indexOf(line);
      void api.documents.open(path, at < 0 ? undefined : at + 1, { vaultId });
    },
    send: ({ place, words }, into) => {
      const { vaultId, path } = place;
      return chat.runErrand({ work: { kind: 'note', key: docKeyOf(vaultId, path), title: noteTitleOf(path) }, words: api.i18n.t('assistant.errand.message', { note: path.slice(path.lastIndexOf('/') + 1), words }), errand: place, into });
    },
    redraw,
  });

  /** The name he chose; null until the settings were read. The one in force can be another (a companion's), and both call. */
  let chosen: string | null = null;
  const readChosen = async (): Promise<void> => {
    chosen = (await api.appConfig.get()).assistant.name;
  };
  const look = (askAgain: boolean): void => {
    const names = chosen === null ? [] : errandNames(api.i18n.t('assistant.speaker.assistant'), chosen);
    if (names.join() !== errands.names.join()) {
      errands.names = names;
      marks.redraw();
    }
    menu.refresh();
    for (const { vaultId, path, buffer } of errands.notes()) {
      if (vaultId !== null && (askAgain || !foreign.has(keyOf({ vaultId, path }))) && errands.in(buffer).length > 0) {
        void ask({ vaultId, path });
      }
    }
  };

  let pause: ReturnType<typeof setTimeout> | undefined;
  /** He types: in a long note, the search waits for a pause. */
  const typed = (length: number): void => {
    clearTimeout(pause);
    if (length > LONG_NOTE) {
      pause = setTimeout(() => look(false), PAUSE_MS);
    } else {
      look(false);
    }
  };

  api.editor.registerExtension('document', marks.extension);
  api.documents.onChange((event) => {
    if (event.type === 'buffer-changed') {
      typed(event.content.length);
    } else if (event.type === 'docs-changed' || event.type === 'active-changed') {
      look(event.type === 'docs-changed');
      marks.redraw(); // a surface is built before its tab is in the list
    }
  });
  /** The connection or the name may have changed in Settings. */
  const settings = async (): Promise<void> => {
    await readChosen().catch(() => undefined);
    look(true);
    marks.redraw();
  };
  api.llm.onCapabilitiesChanged(() => void settings());
  void settings();
  return errands;
}
