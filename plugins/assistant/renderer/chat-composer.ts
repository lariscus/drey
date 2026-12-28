/**
 * What the Assistant keeps of the base composer (req-945 B2, SDK 1.172 / 1.174): in its own chat the note and
 * selection chips, the files, unsaved tabs and images he attached, staging on paste and drop, the attach rows and the
 * queue; as a guest in a conversation that takes one (Pia's day) the open document's chip with its chats, the same
 * attachments and the `@` completion over the vault's notes. What is attached stays in its own chat until he takes it
 * off; in another's it goes with the message that carried it.
 */
import type { ComposerAttachSection, ConversationComposer, ConversationTarget, DreyPluginApi, TurnAttachment } from '../../../shared/plugin-api/renderer';
import { withNamedSigns } from '../../../shared/architecture-change/hidden-signs';
import { attachSections } from './attach-menu.js';
import { fileMentions } from './composer-seams.js';
import { createFileStager } from './composer-staging.js';
import { DOCUMENT_CHATS } from './context-providers.js';
import { openFilePicker, type VaultLists } from './picker-file.js';
import type { AssistantShared } from './assistant-shared.js';
import type { MessageParts } from './message-parts.js';
import type { AssistantState } from './state.js';
import type { UnreadChats } from './unread-chats.js';

type Place = Parameters<ComposerAttachSection['entries'][number]['run']>[0];

export interface ChatComposerDeps {
  readonly api: DreyPluginApi;
  readonly state: AssistantState;
  readonly shared: AssistantShared;
  readonly lists: VaultLists;
}

/** The attach menu's rows: the vault's files and images, files of this computer (req-875). */
function sections({ api, state, lists }: ChatComposerDeps): readonly ComposerAttachSection[] {
  let place: Place | null = null;
  const pick = (kind: 'files' | 'images') => (): void | Promise<void> => {
    const at = place;
    if (at !== null) {
      return new Promise((closed) => openFilePicker(api, state.parts, lists, { anchor: at.anchor, kind, above: at.above, closed }));
    }
  };
  return attachSections(api, { vaultFiles: pick('files'), vaultImages: pick('images'), computerFiles: () => state.attachExternal() }).map((section) => ({
    ...section,
    entries: section.entries.map((entry) => ({
      ...entry,
      run: (at: Place) => {
        place = at;
        return entry.run();
      },
    })),
  }));
}

function attach(state: AssistantState, attachment: TurnAttachment): void {
  if (attachment.kind === 'file') {
    state.parts.addFile(attachment.path);
  } else if (attachment.kind === 'image') {
    state.parts.addImage(attachment.path);
  } else {
    // Milestone 857's later change: a kind the Assistant takes no part of is said, never dropped unsaid.
    state.noteRefused([{ path: attachment.kind === 'image-data' ? attachment.mime : attachment.path, reason: 'unsupported' }]);
  }
}

function detach(parts: MessageParts, attachment: TurnAttachment): void {
  if (attachment.kind === 'image') {
    parts.removeImage(attachment.path);
  } else if (attachment.kind === 'scratch') {
    parts.removeScratch(attachment.path);
  } else if (attachment.kind === 'file') {
    parts.removeFile(attachment.path);
  }
}

/** What both composers share: the open note, the attachments, staging, the attach rows. */
function commonParts(deps: ChatComposerDeps): Pick<ConversationComposer, 'note' | 'noteVault' | 'dropNote' | 'attachments' | 'attach' | 'detach' | 'stage' | 'attachSections' | 'onChange'> {
  const { api, state } = deps;
  const stage = createFileStager(api, state);
  return {
    note: () => (state.parts.noteIncluded() ? state.parts.notePath() : null),
    noteVault: () => state.parts.noteVault(),
    dropNote: () => state.parts.setNoteIncluded(false),
    attachments: () => [
      ...state.parts.extraFiles().map((path): TurnAttachment => ({ kind: 'file', path })),
      ...state.parts.scratchFiles().map((scratch): TurnAttachment => ({ kind: 'scratch', path: scratch.docPath })),
      ...state.parts.images().map((path): TurnAttachment => ({ kind: 'image', path })),
    ],
    attach: (attachment) => attach(state, attachment),
    detach: (attachment) => detach(state.parts, attachment),
    stage: (files) => stage(files),
    attachSections: () => sections(deps),
    onChange: (listener) => state.subscribe(listener),
  };
}

/** The composer parts of the Assistant's own chat. */
export function createChatComposer(deps: ChatComposerDeps & { readonly unread: Pick<UnreadChats, 'typing'> }): ConversationComposer {
  const { api, state, shared, unread } = deps;
  return {
    ...commonParts(deps),
    noteRefused: () => state.parts.noteRefusal(),
    // req-490: the open note's selection rides the next question only while its chip shows; it keeps its file.
    selection: () => {
      const text = state.parts.selection();
      const file = state.parts.selectionFile();
      return text === null ? null : { text, ...(file === null ? {} : { file }) };
    },
    dropSelection: () => state.parts.dropSelection(),
    leads: () => [
      ...state.things.all().map(({ key, title }) => ({ label: withNamedSigns(title), dropTitle: api.i18n.t('assistant.thing.remove'), drop: () => state.things.drop(key) })),
      ...state.parts.skills.all().map((chip) => ({
        label: chip.draft === true ? api.i18n.t('assistant.skill.chip_draft', { name: chip.name }) : chip.name,
        dropTitle: api.i18n.t('assistant.skill.chip_remove'),
        drop: () => state.parts.skills.drop(chip),
      })),
    ],
    // What the Web chip stands for is switched in Settings, and nothing tells a plugin: look again when he comes.
    visited: () => void shared.refreshWeb(),
    draft: (text, typed) => {
      state.drafting(text);
      if (typed) {
        unread.typing(state.activeChatPath());
      }
    },
  };
}

/** The parts the Assistant offers other conversations that take a guest's; one per target, so the composer keeps it. */
export function createGuestParts(deps: ChatComposerDeps): (target: ConversationTarget) => ConversationComposer {
  const { state, lists } = deps;
  const base = commonParts(deps);
  const parts = (keepsDay: boolean): ConversationComposer => {
    // req-813: the open document rides into the day's conversation too — it binds the message to it.
    const note = (): string | null => (keepsDay ? base.note() : null);
    return {
      ...base,
      note,
      selection: () => null,
      dropSelection: () => undefined,
      reference: () => (note() === null ? { on: [] } : { on: [DOCUMENT_CHATS], options: { [DOCUMENT_CHATS]: state.docChats().map((chat) => ({ path: chat.path, title: chat.title })) } }),
      mentions: async (query) => fileMentions(await lists.files.ensureLoaded(), query),
      taken: (attachments) => attachments.forEach((one) => base.detach(one)),
    };
  };
  const ofDay = parts(true);
  const ofOther = parts(false);
  return (target) => (target.dayTopic === undefined ? ofOther : ofDay);
}
