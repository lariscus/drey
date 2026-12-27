/**
 * The Assistant takes notes about an element of a web page (SDK 1.228, ADR-0158): each becomes a message, in the open
 * chat or as the first of a new one (ADR-0191), with the owner's words as the message and the picture and the element's
 * description as its attachments. What comes from a page is text from others: the chat it goes into counts as one that
 * read some (ADR-0152).
 */
import type { DreyPluginApi, ElementNote, ElementNoteOutcome, ElementNoteReceiver, TurnAttachment } from '../../../shared/plugin-api/renderer';
import { stagedAsset, stagedAttachmentsDir, uniqueStagedName } from '../shared/stage.js';
import type { ChatTarget } from './chat-target.js';
import type { AssistantState } from './state.js';
import { localToday, noteTitleOf } from './work.js';

export interface ElementNoteDeps {
  readonly api: Pick<DreyPluginApi, 'elementNotes' | 'i18n' | 'llm' | 'vault'>;
  readonly state: Pick<AssistantState, 'parts' | 'asking' | 'error' | 'activeChatPath' | 'chats' | 'subscribe'>;
  readonly chat: Pick<ChatTarget, 'startOn' | 'sendInto' | 'giveBack'>;
  /** The folder of the chats, whose `attachments/` takes the files. */
  chatsDir(): string;
}

/** The open chat first: he most often goes on with it. */
export function elementNoteReceivers(deps: ElementNoteDeps): readonly ElementNoteReceiver[] {
  const { api, state } = deps;
  const open = (): string | null => state.activeChatPath();
  const label = (): string => {
    const path = open();
    return path === null ? '' : api.i18n.t('assistant.element_note.this_chat', { title: state.chats().find((chat) => chat.path === path)?.title || noteTitleOf(path) });
  };
  return [
    {
      id: 'assistant.open-chat',
      get label() {
        return label();
      },
      offered: () => open() !== null,
      onChange: (listener) => {
        const now = (): string => `${open() ?? ''}\n${label()}`;
        let before = now();
        // The chat says more than this, each word of an answer too.
        return state.subscribe(() => {
          if (before !== now()) {
            before = now();
            listener();
          }
        });
      },
      receive: receiveOnce(deps, open),
    },
    {
      id: 'assistant.chat',
      get label() {
        return api.i18n.t('assistant.element_note.new_chat');
      },
      receive: receiveOnce(deps, () => null),
    },
  ];
}

/** `into`: the chat a note goes into, as it is when the note comes; null: a new one. */
function receiveOnce(deps: ElementNoteDeps, into: () => string | null): ElementNoteReceiver['receive'] {
  const { api } = deps;
  /** By id, for as long as the window lives: the owner may send a note again before the first answer is there. */
  const known = new Map<string, Promise<ElementNoteOutcome>>();
  const take = async (note: ElementNote): Promise<ElementNoteOutcome> => {
    const refused = !api.llm.enabled() ? 'assistant.element_note.off' : deps.state.asking() ? 'assistant.element_note.busy' : null;
    return refused === null ? send(deps, note, into()) : { taken: false, reason: api.i18n.t(refused) };
  };
  return (note) => {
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
  };
}

/** How often it is looked whether the chat has the note. */
const LOOK_EVERY_MS = 500;

/**
 * Taken once his words stand in a chat note, which is before the model answers. Until then the note stays open in the
 * browser, and when nothing went out it keeps them. If the answer fails later, the chat loses the message again, and
 * his words and the files wait in the composer.
 */
async function send(deps: ElementNoteDeps, note: ElementNote, into: string | null): Promise<ElementNoteOutcome> {
  const { api, state, chat } = deps;
  const attachments = await stage(deps, note);
  const file = nameOfFile(attachments);
  const before = new Map<string, number>((await chatNotes(deps)).map((path) => [path, Infinity]));
  if (into !== null) {
    before.set(into, await timesIn(deps, into, file));
  }
  if (state.asking() || (into !== null && state.activeChatPath() !== into)) {
    return { taken: false, reason: api.i18n.t(state.asking() ? 'assistant.element_note.busy' : 'assistant.chat.not_open') };
  }
  let sent: boolean | null = null;
  const done = (into === null ? chat.startOn({ kind: 'day', day: localToday() }, note.words, attachments) : chat.sendInto(into, note.words, attachments))
    .catch(() => false)
    .then((went) => (sent = went));
  while (sent === null) {
    await Promise.race([done, new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS))]);
    if (sent === null && (await stands(deps, before, file))) {
      void done.then((went) => (went ? undefined : giveBack(deps, note.words, attachments)));
      return { taken: true };
    }
  }
  return sent ? { taken: true } : { taken: false, reason: state.error() ?? '' };
}

const chatNotes = async ({ api, chatsDir }: ElementNoteDeps): Promise<readonly string[]> =>
  (await api.vault.listFiles()).filter((entry) => entry.type === 'file' && entry.relativePath.startsWith(`${chatsDir()}/`) && entry.relativePath.endsWith('.md')).map((entry) => entry.relativePath);

const nameOfFile = (attachments: readonly TurnAttachment[]): string => {
  const file = attachments.find((one) => one.kind === 'file')?.path ?? '';
  return file.slice(file.lastIndexOf('/') + 1);
};

const timesIn = async ({ api }: ElementNoteDeps, path: string, name: string): Promise<number> => (await api.vault.readFile(path)).content.split(name).length - 1;

/** Whether a chat names the file of this note more often than `before`: main writes his message with it in one step. */
async function stands(deps: ElementNoteDeps, before: ReadonlyMap<string, number>, file: string): Promise<boolean> {
  try {
    for (const path of (await chatNotes(deps)).filter((one) => before.get(one) !== Infinity && !one.endsWith(`/${file}`))) {
      if ((await timesIn(deps, path, file)) > (before.get(path) ?? 0)) {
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
