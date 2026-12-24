/**
 * The Assistant takes notes about an element of a web page (SDK 1.228, ADR-0158): each becomes the first message of a new
 * chat, with the owner's words as the message and the picture and the element's description as its attachments. A new
 * chat, because what comes from a page is text from others and stays with the conversation that read it (ADR-0152).
 */
import type { DreyPluginApi, ElementNote, ElementNoteOutcome, ElementNoteReceiver, TurnAttachment } from '../../../shared/plugin-api/renderer';
import { stagedAttachmentsDir, uniqueStagedName } from '../shared/stage.js';
import type { ChatTarget } from './chat-target.js';
import type { AssistantState } from './state.js';
import { localToday } from './work.js';

export interface ElementNoteDeps {
  readonly api: Pick<DreyPluginApi, 'elementNotes' | 'i18n' | 'llm' | 'vault'>;
  readonly state: Pick<AssistantState, 'parts'>;
  readonly chat: Pick<ChatTarget, 'startOn'>;
  /** The folder of the chats, whose `attachments/` takes the files. */
  chatsDir(): string;
}

export function elementNoteReceiver(deps: ElementNoteDeps): ElementNoteReceiver {
  const { api } = deps;
  return {
    id: 'assistant.chat',
    label: api.i18n.t('assistant.responder.label'),
    receive: async (note): Promise<ElementNoteOutcome> => {
      if (!api.llm.enabled()) {
        return { taken: false, reason: api.i18n.t('assistant.element_note.off') };
      }
      const attachments = await stage(deps, note);
      void start(deps, note.words, attachments);
      return { taken: true };
    },
  };
}

/** Both files lie beside the chats, like a picture pasted into the composer, so that the chat still has them tomorrow. */
async function stage({ api, state, chatsDir }: ElementNoteDeps, note: ElementNote): Promise<readonly TurnAttachment[]> {
  const beside = `${chatsDir()}/element.md`;
  const dir = stagedAttachmentsDir(beside);
  const there = (await api.vault.listFiles()).filter((entry) => entry.type === 'file' && entry.relativePath.startsWith(`${dir}/`)).map((entry) => entry.relativePath.slice(dir.length + 1));
  const file = `${dir}/${uniqueStagedName('page-element.md', there)}`;
  await api.vault.writeFile(file, api.elementNotes.asText(note));
  const image = note.picture === null ? [] : [await api.vault.saveAsset(note.picture, 'png', beside)];
  // Said before anything can attach them: whatever chat carries one of them read text from others.
  [file, ...image].forEach((path) => state.parts.markForeign(path, note.foreignSource));
  return [...image.map((path): TurnAttachment => ({ kind: 'image', path })), { kind: 'file', path: file }];
}

/** Waits for a running answer. What could not go out stands in the composer, his words with the attachments. */
async function start({ state, chat }: ElementNoteDeps, words: string, attachments: readonly TurnAttachment[]): Promise<void> {
  const sent = await chat.startOn({ kind: 'day', day: localToday() }, words, attachments).catch(() => false);
  if (!sent) {
    for (const one of attachments) {
      if (one.kind === 'image') {
        state.parts.addImage(one.path);
      } else if (one.kind === 'file') {
        state.parts.addFile(one.path);
      }
    }
  }
}
