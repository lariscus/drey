/**
 * The Assistant takes notes about an element of a web page (SDK 1.228, ADR-0158): each becomes the first message of a new
 * chat, with the owner's words as the message and the picture and the element's description as its attachments. A new
 * chat, because what comes from a page is text from others and stays with the conversation that read it (ADR-0152).
 */
import type { DreyPluginApi, ElementNote, ElementNoteOutcome, ElementNoteReceiver, TurnAttachment } from '../../../shared/plugin-api/renderer';
import { stagedAsset, stagedAttachmentsDir, uniqueStagedName } from '../shared/stage.js';
import type { ChatTarget } from './chat-target.js';
import type { AssistantState } from './state.js';
import { localToday } from './work.js';

export interface ElementNoteDeps {
  readonly api: Pick<DreyPluginApi, 'elementNotes' | 'i18n' | 'llm' | 'vault'>;
  readonly state: Pick<AssistantState, 'parts' | 'asking' | 'error'>;
  readonly chat: Pick<ChatTarget, 'startOn' | 'giveBack'>;
  /** The folder of the chats, whose `attachments/` takes the files. */
  chatsDir(): string;
}

export function elementNoteReceiver(deps: ElementNoteDeps): ElementNoteReceiver {
  const { api } = deps;
  /** By id, for as long as the window lives: the owner may send a note again before the first answer is there. */
  const known = new Map<string, Promise<ElementNoteOutcome>>();
  const take = async (note: ElementNote): Promise<ElementNoteOutcome> => {
    const refused = !api.llm.enabled() ? 'assistant.element_note.off' : deps.state.asking() ? 'assistant.element_note.busy' : null;
    return refused === null ? send(deps, note) : { taken: false, reason: api.i18n.t(refused) };
  };
  return {
    id: 'assistant.chat',
    get label() {
      return api.i18n.t('assistant.speaker.assistant');
    },
    receive: (note): Promise<ElementNoteOutcome> => {
      const before = known.get(note.id);
      if (before !== undefined) {
        return before;
      }
      const outcome = take(note);
      known.set(note.id, outcome);
      // Not taken: the same note may come again.
      const forget = (): void => void known.delete(note.id);
      void outcome.then(({ taken }) => (taken ? undefined : forget()), forget);
      return outcome;
    },
  };
}

/** How often it is looked whether the chat has the note. */
const LOOK_EVERY_MS = 500;

/**
 * Taken once his words stand in a chat note, which is before the model answers. Until then the note stays open in the
 * browser, and when nothing went out it keeps them. If the answer fails later, the chat loses the message again, and
 * his words and the files wait in the composer.
 */
async function send(deps: ElementNoteDeps, note: ElementNote): Promise<ElementNoteOutcome> {
  const { state, chat } = deps;
  const attachments = await stage(deps, note);
  const before = new Set(await chatNotes(deps));
  let sent: boolean | null = null;
  const done = chat
    .startOn({ kind: 'day', day: localToday() }, note.words, attachments)
    .catch(() => false)
    .then((went) => (sent = went));
  while (sent === null) {
    await Promise.race([done, new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS))]);
    if (sent === null && (await stands(deps, before, attachments))) {
      void done.then((went) => (went ? undefined : giveBack(deps, note.words, attachments)));
      return { taken: true };
    }
  }
  return sent ? { taken: true } : { taken: false, reason: state.error() ?? '' };
}

const chatNotes = async ({ api, chatsDir }: ElementNoteDeps): Promise<readonly string[]> =>
  (await api.vault.listFiles()).filter((entry) => entry.type === 'file' && entry.relativePath.startsWith(`${chatsDir()}/`) && entry.relativePath.endsWith('.md')).map((entry) => entry.relativePath);

/** Whether a new chat note names the files of this note: main writes his message with them in one step. */
async function stands(deps: ElementNoteDeps, before: ReadonlySet<string>, attachments: readonly TurnAttachment[]): Promise<boolean> {
  const file = attachments.find((one) => one.kind === 'file')?.path ?? '';
  try {
    for (const path of (await chatNotes(deps)).filter((one) => !before.has(one) && one !== file)) {
      if ((await deps.api.vault.readFile(path)).content.includes(file.slice(file.lastIndexOf('/') + 1))) {
        return true;
      }
    }
  } catch {
    // Not readable now: looked at again.
  }
  return false;
}

function giveBack({ state, chat }: ElementNoteDeps, words: string, attachments: readonly TurnAttachment[]): void {
  chat.giveBack(words);
  for (const one of attachments) {
    if (one.kind === 'image') {
      state.parts.addImage(one.path);
    } else if (one.kind === 'file') {
      state.parts.addFile(one.path);
    }
  }
}

/** Both files lie beside the chats, like a picture pasted into the composer, so that the chat still has them tomorrow. */
async function stage({ api, state, chatsDir }: ElementNoteDeps, note: ElementNote): Promise<readonly TurnAttachment[]> {
  const beside = `${chatsDir()}/element.md`;
  const dir = stagedAttachmentsDir(beside);
  const there = (await api.vault.listFiles()).filter((entry) => entry.type === 'file' && entry.relativePath.startsWith(`${dir}/`)).map((entry) => entry.relativePath.slice(dir.length + 1));
  const file = `${dir}/${uniqueStagedName('page-element.md', there)}`;
  await api.vault.writeFile(file, api.elementNotes.asText(note));
  const image = note.picture === null ? [] : [stagedAsset(beside, await api.vault.saveAsset(note.picture, 'png', beside))];
  // Said before anything can attach them: whatever chat carries one of them read text from others.
  [file, ...image].forEach((path) => state.parts.markForeign(path, note.foreignSource));
  return [...image.map((path): TurnAttachment => ({ kind: 'image', path })), { kind: 'file', path: file }];
}
