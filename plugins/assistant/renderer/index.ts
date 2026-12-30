import { registerComposerSeams } from './composer-seams.js';
import type {
  DreyPluginApi,
  PluginRendererModule,
} from '../../../shared/plugin-api/renderer';
import { AssistantModels } from './assistant-models.js';
import { createChatComposer } from './chat-composer.js';
import { createChatTarget } from './chat-target.js';
import { doorStrip } from './door.js';
import { elementNoteReceivers } from './element-note.js';
import { registerSkillCommands } from './skill-commands.js';
import { skillsSlashSource } from './prompt-slash.js';
import { createVaultFileCache } from './vault-files.js';
import { askTurnParts, createAssistantTurns } from './assistant-turns.js';
import { ASSISTANT_RESPONDER_ID, type AskRequest } from '../shared/ask.js';
import { createThreadAnswers } from './thread-answer.js';
import { registerReview } from './review.js';
import { latestDocChat } from './doc-chat.js';
import { docKeyOf, noteTitleOf } from './work.js';
import { answerBuildCall } from './build-call.js';
import { answerAtDesk } from './desk-answer.js';
import { answerViewCall } from './view-call.js';
import { afterAnswer } from './after-answer.js';
import { answerOpenCall } from './open-call.js';
import { drawingShown, followFocus } from './follow-focus.js';
import { turnCards } from './turn-cards.js';
import { EffortPicks } from './effort-picks.js';
import { ProfilePicks } from './profile-picks.js';
import { defaultEffort } from '../shared/effort.js';
import { isConceptNote } from '../../../shared/markdown/note-kind';
import { uid } from './uid.js';
import { AwayRuns } from './away-runs.js';
import { UnreadChats } from './unread-chats.js';
import { AssistantState, type AssistantPorts } from './state.js';
import { createAssistantShared } from './assistant-shared.js';
import { STAGE_IMAGE_EXTENSIONS } from '../shared/stage.js';
import { registerErrands } from './errands/index.js';
import { registerDefaultPrompts } from './default-prompt-source.js';
import { assistantCardRenderers } from './card-renderers.js';
import type { ViewChoice } from './view-card.js';
import { ReportCards } from './report-card.js';
import { ABILITY_IPC, OPEN_DAY_CHAT, OPEN_THING_CHAT, THINGS_CHANGED, type TabRef, type ThingRef } from '../shared/ability-card.js';
import { refusedNotice, afterWriteLine, keyOfThing } from '../../../shared/conversation';
import { contentHash } from '../../../shared/review/diagram-change';

/**
 * The Assistant plugin's renderer (ADR-0044): the assistant dock
 * chat. Since req-945 B2 the base host draws it (the panel `assistant`, the composer, the chat
 * list): this module registers the chat as a conversation target (`chat-target.ts`), its composer
 * parts (`chat-composer.ts`) and the door to the open document's chats.
 * A skill or a prompt file starts from the composer's `/` menu (`prompt-slash.ts`). Since req-490
 * the open note's selection rides the composer as a chip (`selection-changed`, SDK 1.86). The panel reuses the built-in widget id
 * `assistant` so every persisted dock layout and the `widgets.disabled`
 * list survive the conversion (ADR-0044 rule 5).
 */
/** req-854: what `deactivate` takes down — the chat too, so it does not stream on without its Stop. */
let teardown: (() => void) | null = null;

const plugin: PluginRendererModule = {
  activate(api: DreyPluginApi) {
    // -- ports + state ---------------------------------------------------------
    // req-878 (ADR-0133): every ask is a turn of the base on the Assistant's responder; Stop is the turn's.
    const turns = createAssistantTurns(api);
    // req-880 (SDK 1.161): the Assistant's name and its model menu, the one the composer draws for every responder.
    const effort = new EffortPicks();
    const profiles = new ProfilePicks();
    const assistantModels = new AssistantModels(api, { effort, profiles }, (ofProfile) => {
      const note = state.parts.now(undefined).note;
      return defaultEffort({ review: false, concept: note !== null && isConceptNote(note.body), ofProfile });
    });
    assistantModels.watch();
    api.conversations.registerResponder(assistantModels.responder());
    // req-883 (SDK 1.163): the document's chats, as a context provider.
    const viewChoices = new Map<string, ViewChoice>();
    // Calls that were on their way to this window before it started over are answered by nobody: main lets them go. It
    // says which window this is; without that, an answer opens nothing here.
    const windowId = api.backend.invoke('chat:windowStarted').then(
      (id) => (typeof id === 'number' ? { window: id } : {}),
      () => ({}),
    );
    /** What a message of the chat carries of this window. */
    const windowFacts = (): Pick<AskRequest, 'crew' | 'crewAnswer' | 'crewPlugin' | 'views'> => {
      // req-551, D-155: a crew request in the model's chat gets the sentence that says where the crew is. The plugin
      // that takes orders brings the sentence; without such a plugin there is no crew and nothing to say of it.
      // req-684: with a crew there, the call also carries `build` (its work comes back here, `chat:build`).
      // Another conversation beside this chat (Blender's) is no crew: who takes orders decides.
      const crewAnswer = api.editor.workAnswer();
      const crewPlugin = api.editor.workPlugin();
      const crew = api.editor.takesOrders() ? 'elsewhere' : crewAnswer !== null ? 'absent' : undefined;
      // req-746: what a proposed view may name now rides the ask, so `propose_view` is handed this call's lists.
      return { ...(crew === undefined ? {} : { crew }), ...(crewAnswer === null ? {} : { crewAnswer }), ...(crewPlugin === null ? {} : { crewPlugin }), views: api.ui.viewProposals.facts() };
    };
    const ports: AssistantPorts = {
      effort,
      profiles,
      // req-962 (SDK 1.175): the chat note, its turns and their state are the base's; `state.ts` keeps what rides them.
      openConversation: (spec) => api.conversations.openModelConversation({ ...spec, responder: ASSISTANT_RESPONDER_ID }),
      turnCards: (turn) => turnCards(api.i18n.t.bind(api.i18n), turn, (id) => ['kept', 'discarded'].includes(viewChoices.get(id)?.kind ?? '')),
      turnParts: async (request) =>
        askTurnParts(api, { ...request, ...windowFacts(), ...(await windowId) }).then(({ parts, vaultsUnread }) => ({
          parts,
          ...(vaultsUnread ? { notice: api.i18n.t('assistant.ask.vaults_unread') } : {}),
        })),
      attachExternal: (referenceNote) =>
        api.backend.invoke('chat:attachExternal', { referenceNote }) as Promise<{
          staged: { path: string; kind: 'file' | 'image' }[];
          skipped: string[];
        }>,

      // -- shared -----------------------------------------------------------------
      words: {
        tryEnded: (name) => api.i18n.t('assistant.skill.try_ended', { name }),
        thingGone: () => api.i18n.t('assistant.thing.gone'),
      },
      describeRefused: (refused) => refusedNotice(refused, (key, params) => api.i18n.t(key, params)),
      readVaultFile: async (path) => {
        const open = api.documents.get(path);
        if (open !== null && open.kind === 'text') {
          return open.buffer;
        }
        try {
          return (await api.vault.readFile(path)).content;
        } catch {
          return null; // Gone from the vault (or unreadable).
        }
      },
      scratchBody: (docPath) => {
        const open = api.documents.get(docPath);
        return open !== null && open.kind === 'text' ? open.buffer : null;
      },
      // The snapshot lives in the hidden `.drafts/` scratch area (invisible
      // to the file tree and indexes), name derived from the tab so each
      // scratch source owns one file that later sends overwrite.
      writeScratchSnapshot: async (docPath, body) => {
        const open = api.documents.get(docPath);
        const base = docPath.split(/[\\/]/).pop() ?? 'untitled';
        const safe = (base.replace(/[^A-Za-z0-9._-]/g, '_') || 'untitled').replace(/\.md$/i, '');
        // Milestone 857's second later change: one file per tab's full path, so two tabs of one name never share it.
        const path = `.drafts/assistant/${open?.vaultId ?? 'scratch'}-${safe}-${contentHash(`${open?.vaultId ?? ''}::${docPath}`)}.md`;
        await api.vault.writeFile(path, body);
        return path;
      },
      noteDoc: (path, vaultId) => {
        const open = api.documents.get(path, vaultId === undefined ? undefined : { vaultId });
        if (open === null) {
          // An open drawing goes by its name: main reads the file, the model its boxes and arrows.
          const drawing = api.documents.list().flatMap((doc) => drawingShown(doc) ?? []).find((file) => file.path === path && (vaultId === undefined || file.vaultId === vaultId));
          return drawing === undefined ? null : { path, body: '', vaultId: drawing.vaultId };
        }
        return open.kind === 'text' ? { path: open.path, body: open.buffer, vaultId: open.vaultId, ...(open.readOnly === true ? { readOnly: true } : {}) } : null;
      },
      things: {
        ofTab: (key, vaultId) => api.backend.invoke(ABILITY_IPC.ofTab, { key, vaultId } satisfies TabRef) as Promise<ThingRef | null>,
        titleOf: async (thing) => ((await api.backend.invoke(ABILITY_IPC.thing, thing)) as { readonly title: string } | null)?.title ?? null,
      },
      // req-404: a proposed rewrite becomes suggestions in the Comments panel (ADR-0113), not a dialog.
      suggestChange: (request) => api.comments.suggest({ vaultId: request.vaultId, path: request.path, after: request.after, why: request.why }),
      externalTools: async () => (await api.appConfig.get()).tools,
      listVaults: async () => {
        const list = await api.vault.listVaults();
        return list.map((vault) => ({
          id: vault.id,
          name: vault.name,
          active: vault.active === true,
          ...(vault.chatsDir !== undefined ? { chatsDir: vault.chatsDir } : {}),
        }));
      },
    };

    // req-854: the chips that are one setting for every conversation, and the chat's own state (it outlives the panel's
    // mounts).
    const shared = createAssistantShared(ports);
    // req-942 (SDK 1.167): its own rows as card renderers, drawn wherever a conversation's card names one.
    const reports = new ReportCards(api);
    for (const renderer of assistantCardRenderers(api, shared, reports, viewChoices)) {
      api.conversations.registerCardRenderer(renderer);
    }
    const files = createVaultFileCache(api, '.md', '.pdf');
    // req-944 (SDK 1.169): the Web chip and the vault's notes and PDFs for `@`, on the base's composer seams.
    const offComposerSeams = registerComposerSeams(api, shared, files, profiles);
    const state = new AssistantState(ports, shared);
    // req-881 (SDK 1.164): the skills and prompt files in the `/` menu; a chat's commands are the base host's.
    api.conversations.registerSlashSource(
      skillsSlashSource(api.i18n.t('assistant.skill.section'), {
        load: () => api.skills.list(),
        empty: api.i18n.t('assistant.skill.none'),
        draft: api.i18n.t('assistant.skill.draft'),
        tooLong: api.i18n.t('assistant.skill.too_long'),
        responder: ASSISTANT_RESPONDER_ID,
        pick: (chip) => state.parts.skills.pick(chip),
      }),
    );
    // req-945 B2 (SDK 1.174): the chat, its composer parts and the door, for the base host.
    const lists = { files, images: createVaultFileCache(api, ...STAGE_IMAGE_EXTENSIONS) };
    const unread = new UnreadChats(api.backend, { known: () => state.chats(), told: (news) => state.refreshChats().then(() => state.wrote(news)) });
    const away = new AwayRuns(api.backend);
    const chat = createChatTarget({ api, state, reports, unread, away, composer: createChatComposer({ api, state, shared, lists, unread }) });
    api.conversations.registerTargets({ targets: () => [chat.target], onChange: () => () => undefined });
    api.conversations.registerStrip(doorStrip(api, state, (path) => chat.open(path)));
    registerErrands({ api, chat, chatsDir: () => shared.chatsDir() });
    // SDK 1.228 (ADR-0158, ADR-0191): what he says about an element of a web page goes into the open chat, or opens one.
    for (const receiver of elementNoteReceivers({ api, state, chat, chatsDir: () => shared.chatsDir() })) {
      api.elementNotes.registerReceiver(receiver);
    }
    registerSkillCommands({ api, state, chat });
    teardown = () => {
      offComposerSeams();
      chat.dispose();
      lists.files.dispose();
      lists.images.dispose();
      state.dispose();
    };
    // req-684: the `build` tool's work — the hand-over seam runs the bar's very Build; the outcome goes back.
    api.backend.on('chat:build', (data) => void answerBuildCall(api, data));
    api.backend.on('chat:view', (data) => void answerViewCall(api, data));
    const chats = {
      list: () => (state.chatsFailed() ? null : [...state.chats()].sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''))),
      openAfterAnswer: (path: string) => afterAnswer(state, () => chat.open(path)),
    };
    api.backend.on('chat:open', (data) => void answerOpenCall({ api, chats }, data));
    api.backend.on('chat:deskAnswer', (data) =>
      void answerAtDesk(
        {
          listChats: async () => (await state.refreshChats(), state.chats()),
          noteDoc: (path, vaultId) => ports.noteDoc(path, vaultId),
          web: () => shared.web() && shared.webAvailable(),
          ask: async (request, taskId) => turns.ask({ ...request, ...windowFacts(), ...(await windowId) }, taskId),
          suggestChange: (request) => ports.suggestChange(request),
          answered: (said) => api.backend.invoke('chat:deskAnswered', said),
        },
        data,
      ),
    );
    void shared.refreshWeb();
    // An ability that came or went may be the only thing the Web button opens.
    void unread.read();
    void away.read();
    api.backend.on(THINGS_CHANGED, () => {
      void shared.refreshWeb();
      state.things.refresh();
    });
    // A plugin leads to the chat of one of its things (`ctx.abilities.openChat`).
    const sayUnopened = (opened: boolean): void => {
      if (!opened) {
        api.ui.toast({ text: api.i18n.t(state.asking() ? 'assistant.skill.busy' : 'assistant.no_chats') });
      }
    };
    api.backend.on(OPEN_THING_CHAT, (data) => void chat.openThing(keyOfThing(data as ThingRef)).then(sayUnopened));
    api.backend.on(OPEN_DAY_CHAT, () => void chat.openDay().then(sayUnopened));
    // Vault writes elsewhere (or our own chat-note appends) stale the
    // picker cache; the lazy cache reloads on the next open. The same
    // round covers registry mutations (add/remove).
    api.vault.onChanged(() => {
      void state.refreshChats();
      void unread.read(); // another workspace has other chats
      void shared.refreshVaults();
    });

    followFocus(api, state.parts, state.things);

    // req-348 (New concept): the seam other plugins reach through the base command registry. A new chat with the
    // Model, the note attached (since req-404 without live edit: changes arrive as suggestions); `path` names the note (default: the open one). The note is opened
    // by the caller, so the panel follows it like any focus change. `opening` (req-806) is sent at once as the owner's
    // first message — the idea a concept starts with.
    api.commands.register({
      id: 'assistant.newNoteChat',
      label: api.i18n.t('assistant.command.note_chat'),
      run: (payload) => {
        const given = (payload as { path?: unknown; opening?: unknown } | undefined) ?? {};
        const named = given.path;
        const active = api.documents.active();
        const path = typeof named === 'string' ? named : active !== null && active.kind === 'text' ? active.path : null;
        // SDK 1.179: no chat starts on a read-only claimed file.
        if (path === null || api.documents.get(path)?.readOnly === true) {
          return;
        }
        const opening = typeof given.opening === 'string' && given.opening.trim() !== '' ? given.opening.trim() : undefined;
        const vaultId = api.documents.get(path)?.vaultId ?? api.documents.active()?.vaultId ?? null;
        state.parts.openNote(path);
        void chat.startOn({ kind: 'note', key: docKeyOf(vaultId, path), title: noteTitleOf(path) }, opening);
      },
    });
    // req-686 (board P1): Build pressed on the bar — its line goes into the chat open in the panel (a new chat when
    // none is), where the order's proposal card then appears. Reached through the base command registry.
    api.commands.register({
      id: 'assistant.appendBuildLine',
      label: api.i18n.t('assistant.command.build'),
      hidden: true, // Crew runs it by its id; without Crew the palette has nothing to offer there
      run: (payload) => {
        const { ticket, note } = (payload ?? {}) as { ticket?: unknown; note?: unknown };
        if (typeof ticket !== 'string' || ticket === '') {
          return;
        }
        void api.backend
          .invoke('chat:appendBuild', { path: state.activeChatPath(), ticket, ...(typeof note === 'string' ? { note } : {}) })
          .then((reply) => {
            const path = (reply as { path?: unknown } | null)?.path;
            if (typeof path !== 'string') {
              return;
            }
            // The panel may show another conversation: the line is in this chat, so the panel goes there.
            chat.open(path);
          })
          .catch((error: unknown) => api.ui.toast({ text: error instanceof Error ? error.message : String(error) }));
      },
    });
    // req-699 (D5): a reply of the owner in a comment thread is answered at once, in that thread. The turn
    // runs in the note's chat (its newest, a new one when it has none) with the note attached, but the panel
    // stays where it is (D3) — only a chat that is on screen anyway is read again when the turn is in it.
    api.comments.registerReviser(
      createThreadAnswers({
        llmEnabled: () => api.llm.enabled(),
        noteDoc: (path) => ports.noteDoc(path),
        listChats: async () => {
          await state.refreshChats();
          if (state.chatsFailed()) {
            throw new Error(api.i18n.t('assistant.no_chats'));
          }
          return state.chats();
        },
        // No `crew`: the answer to a reply starts no build and no crew request.
        ask: (request, taskId) => turns.ask(request, taskId),
        cancel: (taskId) => turns.cancel(taskId),
        suggestChange: (request) => ports.suggestChange(request),
        question: (count) => api.i18n.t('assistant.thread_send', { count }),
        author: () => api.i18n.t('assistant.speaker.assistant'),
        // The base has the conversations showing that chat read it again (req-962).
        landed: () => void state.refreshChats(),
        // D-314: the answer stands in the thread; what failed after its write is said apart, in the error toast.
        afterWrite: (failed) => {
          const line = afterWriteLine(failed, (key, params) => api.i18n.t(key, params));
          if (line !== null) {
            api.ui.toast({ text: line, kind: 'error' });
          }
        },
        newId: uid,
      }),
    );
    // req-698 (D11): Review on a concept's bar — fresh passes by the profiles the owner picks; the panel stays.
    registerReview(
      api,
      () => void state.refreshChats(),
      uid,
      {
        count: (vaultId, path) => state.chats().filter((chat) => chat.note === docKeyOf(vaultId, path)).length,
        open: (vaultId, path) => {
          const latest = latestDocChat(state.chats().filter((candidate) => candidate.note === docKeyOf(vaultId, path)));
          if (latest !== null) {
            chat.open(latest.path);
          }
        },
        subscribe: (listener) => state.subscribe(listener),
      },
    );

    // req-847: the shipped defaults on Settings → Assistant's *Default prompts* card.
    registerDefaultPrompts(api);
  },

  deactivate() {
    teardown?.();
    teardown = null;
  },
};

export default plugin;
