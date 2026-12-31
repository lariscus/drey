import type {
  MainPluginContext,
  MainPluginModule,
  SdkTaskRecord,
  TaskQueryProvider,
} from '../../../shared/plugin-api';
import type { VaultStatus } from '../../../shared/plugin-api/vault-types';
import { linkedPictures } from '../../../shared/drawn-pictures';
import type { ChatNoteView, ChatSummary } from '../shared/chat-note.js';
import { SEEDED_VAULTS_KEY, folderExists, promptsToSeed } from '../shared/seed-prompts.js';
import {
  TASKS_LIST_SPEC,
  hydrateTaskRecords,
  runTasksListTool,
} from './tasks-tool.js';
import {
  extensionOf,
  externalFileKind,
  stagedAsset,
  stagedAttachmentsDir,
  uniqueStagedName,
} from '../shared/stage.js';
import { ChatEngine } from './chat-engine';
import { fromOthers } from './errand-turn';
import { OPEN_DAY_CHAT, OPEN_THING_CHAT, THINGS_CHANGED } from '../shared/ability-card.js';
import { AWAY_RUNS } from '../shared/away.js';
import { NEWS_TOLD } from '../shared/news.js';
import { MemoryCards, handleMemory } from './memory-cards';
import { AbilityCards, handleAbilities } from './ability-cards';
import { ThingChats } from './thing-chats';
import { PluginNews } from './plugin-news';
import { NewsBooks } from './news-books';
import { handleNews } from './news-ipc';
import { handleReports, ReportFiling } from './report-filing';
import { sdkChatOptions } from './sdk-chat-options';
import { AssistantResponder } from './assistant-responder';
import { AwayChats } from './away-chats';
import { DESK_ANSWER, DESK_ANSWERED, DeskAnswers } from './desk-answers.js';
import { AwayProfiles } from './away-profiles';
import { handleAway } from './away-ipc';
import { handleProfile } from './profile-ipc';
import { SentBook } from './sent-book';
import { AssistantPromptLayers } from './assistant-prompt-layers';
import { promptSources } from './prompt-sources';
import { ensureLayerFile } from './ensure-layer-file';
import { BuildRelay } from './build-tool';
import { Opener, OpenRelay } from './open-tool';
import { ViewRelay } from './view-tool';
import { WindowCalls } from './window-calls';
import { TurnManifestStore } from '../../../shared/node/turn-manifest-store';
import { DocumentSeenStore } from './document-seen-store';
import { ChatSideFiles } from './chat-side-files';
import { sideFileDisk } from './side-file-disk';
import { manifestViewOf } from '../../../shared/llm';
import { foreignFolderOf, foreignLabel, fromPrivate, gatedTasks, heldTask } from '../../../shared/vault-tools';
import { ASSISTANT_RESPONDER_ID, MODEL_CHAT } from '../shared/ask';
import { chatPrivacy } from './chat-privacy';
import { hostReadJudge } from './replay-access';
import { skillDraftOf } from './skill-draft-wiring';
import { templateJudging } from './template-judge';
import { DEFAULT_CHATS_DIR } from '../../../shared/structural-folders';
import { formatDateTime } from '../../../shared/timestamp';
import { createTemplateTools, templateAt, templateRule } from './template-tools';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { app } from 'electron';
import * as path from 'node:path';

/**
 * Flattens the tree-shaped `ctx.vault.list()` result into vault-relative
 * file paths (`children` recursed). `ctx.vault.list()` is the ONLY port
 * carrying non-`.md` files, so the staging-uniquing needs this walk —
 * everything markdown-shaped goes through `listMarkdownFiles()` (flat).
 */
function flattenFileTree(
  entries: readonly {
    relativePath: string;
    type: 'file' | 'directory';
    children?: readonly unknown[];
  }[],
): string[] {
  const out: string[] = [];
  for (const entry of entries) {
    if (entry.type === 'file') {
      out.push(entry.relativePath);
      continue;
    }
    out.push(...flattenFileTree((entry.children ?? []) as typeof entries));
  }
  return out;
}

/**
 * The Assistant plugin's main entry (ADR-0044): the chat engine +
 * chat-note store behind the chat-first panel (ADR-0048). The Actions engine
 * went with req-481.
 */
let quiet = (): void => undefined;

const plugin: MainPluginModule = {
  deactivate: () => quiet(),
  activate(ctx: MainPluginContext) {
    // req-481: the two prompt files that replaced the Action templates, once per vault.
    void seedPrompts(ctx);

    // req-877 (ADR-0133): the chat notes are the base's store now; the Assistant reaches them through the port.
    const chatStore = ctx.conversations.chatNotes;

    // The registry view the chat engine and the scan ports share
    // (ADR-0051): id + display name + the active flag (the scope
    // resolution and the tools note both read it).
    const vaultInfos = async (): Promise<
      readonly { id: string; name: string; active: boolean; chatsDir?: string; exists: boolean }[]
    > => {
      return infosOf(await ctx.vault.listVaults());
    };
    const infosOf = (list: readonly VaultStatus[]) =>
      list.map((vault) => ({
        id: vault.id,
        name: vault.name,
        active: vault.active === true,
        exists: vault.exists,
        path: vault.path,
        ...(vault.dailyDir !== undefined ? { dailyDir: vault.dailyDir } : {}),
        ...(vault.chatsDir !== undefined ? { chatsDir: vault.chatsDir } : {}),
      }));
    // What a running turn asks: the project it was sent from, not the one in front by now (ADR-0149).
    const turnVaults = async () => {
      const own = ctx.conversations.turnProject();
      return own === null ? vaultInfos() : infosOf(own.vaults);
    };
    const turnWorkspaces = async () => ctx.conversations.turnProject()?.workspaces ?? ctx.vault.listWorkspaces();
    const turnWorkspace = async (): Promise<string | null> => (await turnWorkspaces()).find(({ active }) => active)?.id ?? null;

    // The embedding retrieval is gone (ADR-0072): what it left in the
    // app's own data folder — the vector indexes and the downloaded
    // model — is removed once, quietly.
    const userData = app.getPath('userData');
    for (const leftover of [
      path.join(userData, 'plugins', ctx.pluginId, 'semantic-index'),
      path.join(userData, 'models'),
    ]) {
      void rm(leftover, { recursive: true, force: true }).catch(() => undefined);
    }

    // req-581: one JSON line per note turn, kept on this machine, never in the vault (shared/node/turn-manifest-store.ts).
    const manifests = new TurnManifestStore({
      owner: 'assistant',
      root: path.join(ctx.app.userRoot, ctx.pluginId, 'turn-manifests'),
      files: {
        readFile: (file) => readFile(file, 'utf8'),
        writeFile: (file, text) => writeFile(file, text, 'utf8'),
        mkdir: async (dir) => {
          await mkdir(dir, { recursive: true });
        },
      },
      log: (message, level) => ctx.log(message, level === 'error' ? 'warn' : level),
      spend: (report) => ctx.usage.addSpend(report),
    });

    // req-674: the document text a chat's last turn saw, kept on this machine beside the manifests (document-seen-store.ts).
    const seenDocuments = new DocumentSeenStore({
      root: path.join(ctx.app.userRoot, ctx.pluginId, 'document-seen'),
      files: {
        readFile: (file) => readFile(file, 'utf8'),
        writeFile: (file, text) => writeFile(file, text, 'utf8'),
        mkdir: async (dir) => {
          await mkdir(dir, { recursive: true });
        },
      },
      log: (message, level) => ctx.log(message, level),
    });

    // What is kept beside a chat goes with it, and when it does.
    const sideFiles = new ChatSideFiles({
      stores: [manifests, seenDocuments],
      notesIn: (vaultId, under) => ctx.vault.listMarkdownFiles({ vaultId, ...(under === undefined ? {} : { under }) }),
      disk: sideFileDisk,
      log: (message, level) => ctx.log(message, level),
    });
    ctx.vault.onChanged(({ kind, path: at, vaultId, from }) => {
      if (at === undefined || vaultId === undefined) {
        return;
      }
      if (kind === 'delete') {
        chatEngine.forget(at);
        void sideFiles.forget(vaultId, at);
      } else if (kind === 'rename' && from !== undefined) {
        chatEngine.follow(from.path, at);
        void sideFiles.follow(from, { vaultId, path: at });
      }
    });

    const abilityCards = new AbilityCards({
      store: chatStore,
      abilities: ctx.abilities,
      readsOf: (chat, view) => chatEngine.readsOf(chat, view),
      noteReads: (chat, reads) => chatEngine.noteReads(chat, reads),
      ran: (chat, done, order) => news.asked(chat, done, order),
      changed: () => ctx.ipc.emit(THINGS_CHANGED),
      log: (message) => ctx.log(message, 'warn'),
    });
    handleAbilities((channel, run) => ctx.ipc.handle(channel, run), abilityCards, ctx.abilities);
    ctx.abilities.onChange(() => ctx.ipc.emit(THINGS_CHANGED));
    const chatsHome = async () => {
      const vault = (await vaultInfos()).find(({ active }) => active);
      return vault === undefined ? null : { vaultId: vault.id, chatsDir: vault.chatsDir ?? DEFAULT_CHATS_DIR };
    };
    const thingChats = new ThingChats({
      store: chatStore,
      home: chatsHome,
      show: (windowId, thing) => ctx.ipc.emitTo(windowId, OPEN_THING_CHAT, thing),
      showDay: (windowId) => ctx.ipc.emitTo(windowId, OPEN_DAY_CHAT, null),
    });
    ctx.vault.onChanged((event) => void thingChats.changed(event));
    ctx.abilities.holdChats(thingChats);

    const news: PluginNews = new PluginNews({
      enabled: () => ctx.appConfig.get().llm.enabled,
      speaksUp: () => ctx.appConfig.get().assistant.speaksUp !== false,
      abilities: ctx.abilities,
      home: async () => {
        const vaults = await vaultInfos();
        const vaultId = vaults.find(({ active }) => active)?.id;
        return vaultId === undefined ? null : { vaultId, vaultIds: vaults.map(({ id }) => id), workspaceId: await turnWorkspace() };
      },
      store: chatStore,
      newChat: () => ({ provider: ctx.appConfig.get({}).llm.provider, model: ctx.appConfig.get({}).llm.model || null }),
      turns: { mayReadPrivate: (chat) => chatEngine.mayReadPrivate(chat), answering: (chat) => chatEngine.answering(chat), between: (chat, write) => chatEngine.between(chat, write), noteReads: (chat, reads) => chatEngine.noteReads(chat, reads) },
      books: new NewsBooks(ctx.config),
      sentence: (why) => ctx.i18n.t(`assistant.news.${why}`),
      told: (chat) => {
        ctx.ipc.emit(NEWS_TOLD, chat);
        away.look();
      },
      answer: (chat, back, turn) => away.answerOwn(chat, back, turn),
      reportTitle: (title) => ctx.i18n.t('assistant.news.report', { title }),
      log: (message) => ctx.log(message, 'warn'),
    });
    handleNews((channel, run) => ctx.ipc.handle(channel, run), news);
    ctx.abilities.onChange(news.look);
    ctx.appConfig.onChange(news.look);
    ctx.vault.onChanged(({ kind }) => (kind === 'refresh' ? news.look() : undefined));
    quiet = () => news.stop();
    news.look();

    const memoryCards = new MemoryCards({ store: chatStore, memory: ctx.memory, readsOf: (chat, view) => chatEngine.readsOf(chat, view), log: (message) => ctx.log(message, 'warn') });
    handleMemory((channel, run) => ctx.ipc.handle(channel, run), memoryCards);

    if (ctx.vault.filing !== undefined) {
      const reports = new ReportFiling({
        store: chatStore,
        filing: ctx.vault.filing,
        readsOf: (chat, view) => chatEngine.readsOf(chat, view),
        activeVaultId: async () => (await vaultInfos()).find((vault) => vault.active)?.id ?? null,
        untitled: () => ctx.i18n.t('assistant.report.untitled'),
        log: (message) => ctx.log(message, 'warn'),
      });
      handleReports((channel, run) => ctx.ipc.handle(channel, run), reports);
    }

    // req-684: a `build` call goes to the renderer (`chat:build`), its outcome comes back (`chat:buildResult`).
    const buildRelay = new BuildRelay((call) => ctx.ipc.emit('chat:build', call));
    // req-746: a `propose_view` call goes to the renderer, where the host checks it (`chat:view`); the verdict comes back (`chat:viewResult`).
    const pictureCalls = new WindowCalls<boolean>('picture', false);
    // ADR-0223: an answer to her questions given in a window beside the chat goes out through a window's own turn.
    const deskAnswers = new DeskAnswers((answer) => ctx.ipc.emit(DESK_ANSWER, answer));
    const viewRelay = new ViewRelay((call) => ctx.ipc.emit('chat:view', call));
    // ADR-0224: an `open` call goes to the window he wrote in alone, never to another one.
    const openRelay = new OpenRelay((windowId, call) => ctx.ipc.emitTo(windowId, 'chat:open', call));
    const promptLayers = new AssistantPromptLayers({
      newWorkspacesIn: async () => (await ctx.vault.newWorkspacesIn?.()) ?? null,
      workspaces: turnWorkspaces,
      files: { read: (file) => readFile(file, 'utf8').catch(() => null) },
      ensure: ensureLayerFile,
      log: (message, level) => ctx.log(message, level),
    });
    // req-847: Settings → Assistant's *Default prompts* card — the defaults as composed now, and the file *Open* opens.
    ctx.ipc.handle('prompts:defaults', () => promptLayers.states());
    ctx.ipc.handle('prompts:open', (payload) => {
      const id = (payload as { id?: unknown } | null)?.id;
      return typeof id === 'string' ? promptLayers.openPath(id) : null;
    });
    // ADR-0215: the same chats on a page a plugin serves.
    const awayProfiles = new AwayProfiles({
      profiles: () => ctx.appConfig.get({}).allProfiles,
      answers: (view) => chatEngine.answers(view),
      check: (as) => ctx.conversations.withProfile(as, () => Promise.resolve()),
    });
    const away: AwayChats = new AwayChats({
      model: () => {
        const { enabled, model, modelName } = ctx.appConfig.get({}).llm;
        const label = modelName ?? model ?? '';
        return enabled ? { ...(label === '' ? {} : { label }) } : null;
      },
      home: chatsHome,
      store: chatStore,
      answers: (view) => awayProfiles.of(view),
      profiles: () => awayProfiles.ofNewChat(),
      answering: (chat) => chatEngine.answering(chat) !== null,
      news,
      cards: abilityCards,
      abilities: ctx.abilities,
      run: (turn, sink) => ctx.conversations.runRemote(ASSISTANT_RESPONDER_ID, turn, sink),
      runOwn: (turn, sink) => ctx.conversations.runOwn(ASSISTANT_RESPONDER_ID, turn, sink),
      atDesk: (answer) => deskAnswers.run(answer),
      stop: (turnId) => ctx.conversations.stopRemote(turnId),
      book: new SentBook(ctx.config),
      told: (chat) => ctx.ipc.emit(NEWS_TOLD, chat),
      runs: (runs) => ctx.ipc.emit(AWAY_RUNS, runs),
      pictures: { save: (bytes, ext, beside, vaultId) => ctx.vault.saveAsset(bytes, ext, beside, { vaultId }), drop: (path, vaultId) => ctx.vault.delete(path, { vaultId }) },
      sentence: (key, params?: { path: string }) => ctx.i18n.t(key, params),
      log: (message) => ctx.log(message, 'warn'),
    });
    ctx.chats.hold(away);
    handleProfile(ctx);
    handleAway((channel, run) => ctx.ipc.handle(channel, run), away);
    ctx.vault.onChanged((event) => void away.changed(event));
    ctx.appConfig.onChange(away.look);
    ctx.abilities.onChange(away.look);
    // req-878 (ADR-0133): the model is the first responder — the base starts its turn and owns its Stop.
    const responder = new AssistantResponder({
      ask: (request, taskId, signal) => away.follow(taskId, request.chatPath, () => chatEngine.ask(request, taskId, signal)),
      awayAsk: (turnId) => away.askOf(turnId),
      profileOf: async (request, turnId) => {
        const as = await chatEngine.profileOf(request);
        await ctx.conversations.withProfile(as, () => Promise.resolve()).catch((error: unknown) => {
          away.refuse(turnId, error instanceof Error ? error.message : String(error));
          throw error;
        });
        return as;
      },
      cancel: (taskId) => void ctx.llm.cancelTask(taskId),
      // req-581, req-945: a note turn's manifests, keyed by the reply's stamp — added to the base's read of the note.
      annotations: async (chatPath) => {
        const vaultId = (await vaultInfos()).find((vault) => vault.active)?.id;
        const stored = vaultId === undefined ? [] : await manifests.read(vaultId, chatPath);
        return stored.length === 0 ? null : { manifests: Object.fromEntries(stored.map((manifest) => [formatDateTime(new Date(manifest.at)), manifestViewOf(manifest)])) };
      },
    });
    ctx.conversations.registerResponder(responder);
    // D-293 (SDK 1.199): whether a chat has read *Private* content, so the base keeps its draft off the disk.
    ctx.conversations.registerTargetPrivacy(MODEL_CHAT, (chatId) =>
      chatPrivacy(chatId, {
        vaults: () => ctx.vault.listAllVaults(),
        notesIn: (vaultId, under) => ctx.vault.listMarkdownFiles({ vaultId, under }),
        note: (id) => chatStore.read(id),
        readPrivate: (id) => chatEngine.privateReads.holds(id),
        lists: () => ctx.vault.listWorkspaces(),
        judge: hostReadJudge(ctx.vault),
        templateAt: (name) => templateAt(ctx.appConfig.get().templates, name),
      }),
    );
    // ADR-0176: the window asks before it starts an errand; the engine judges the same again.
    ctx.ipc.handle('chat:errandPlace', async (payload) => ({ foreign: await fromOthers(payload, { workspaces: turnWorkspaces, judge: hostReadJudge(ctx.vault) }) }));
    const chatEngine = new ChatEngine(
      chatStore,
      (as) => ctx.appConfig.get(as),
      (messages, options) => ctx.llm.chat(messages, sdkChatOptions(options)),
      () => ctx.llm.capabilities(),
      {
        // req-581: Pia's layers through the SDK's companion seam (the tickets plugin's provider), the
        // tools a call offers as the host merges them, and the note turns' manifests on this machine.
        companion: () => ctx.companion.layersProvider(),
        mayUse: (pluginId) => ctx.conversations.mayUse(pluginId),
        assistantName: () => ctx.i18n.t('assistant.speaker.assistant'),
        // req-874: the base's title service after a new chat's first exchange.
        titles: ctx.conversations.titles,
        guides: () => ctx.guides.list(),
        abilitiesReachWorld: () => ctx.abilities.reachesWorld(),
        abilityRan: (chat, done, order) => news.asked(chat, done, order),
        abilityStates: async (request) => ctx.abilities.states({ ...request, workspaceId: await turnWorkspace() }),
        thingsTold: async (things, request) => {
          const workspaceId = await turnWorkspace();
          const told = await Promise.all(things.map(async ({ ability, id }) => ({ id, said: await ctx.abilities.told(ability, id, { ...request, workspaceId }) })));
          return told.flatMap(({ id, said }) => (said === null ? [] : [{ id, said }]));
        },
        skills: ctx.skills,
        toolSpecs: (options) => ctx.llm.toolSpecs(sdkChatOptions(options)),
        manifests,
        seenDocuments,
        discarded: (chatPath, vaultId) => sideFiles.forget(vaultId, chatPath),
        vaultInFront: async () => (await vaultInfos()).find((vault) => vault.active)?.id ?? null,
        activeVaultId: async () => (await turnVaults()).find((vault) => vault.active)?.id ?? null,
        // req-817: the workspaces with Pia's right on their folders — the gate decides the reach inside one.
        workspaces: turnWorkspaces,
        // req-842: the owner rule over his personal and the active workspace's prompt layer.
        promptLayers: () => promptLayers.composeAll(),
        promptSources: (message, layers) =>
          promptSources(
            {
              workspaces: turnWorkspaces,
              folders: async () => {
                const vaultId = (await turnVaults()).find((vault) => vault.active)?.id;
                const inFront = vaultId === undefined ? [] : [{ vaultId, dir: ctx.appConfig.get().templates.promptsDir }];
                // The notes folder's, where there is one.
                const home = ctx.skills.home();
                return home === null || home.vaultId === vaultId ? inFront : [...inFront, home];
              },
              list: (vaultId) => ctx.vault.listMarkdownFiles({ vaultId }),
              read: (vaultId, path) => ctx.vault.read(path, { vaultId }),
            },
            message,
            layers,
          ),
        confirmCall: (call) => ctx.llm.confirmCall(call),
        log: (message, level) => ctx.log(message, level),
        // ADR-0141: an earlier turn's file, judged first (`judgeRead`), is read in the vault it was judged in — no other.
        readVaultText: (path, vaultId) => ctx.vault.read(path, vaultId === null ? undefined : { vaultId }).catch(() => null),
        judgeRead: hostReadJudge(ctx.vault),
        // ADR-0141 rule 3 for the words of a model without tools (`words-only.ts`).
        landingOf: (path, vaultId) => ctx.vault.landingOf(path, vaultId === null ? undefined : { vaultId }),
        confirmOutside: (change, signal) => ctx.vault.confirmWrite(change, signal),
        listVaults: turnVaults,
        // req-654a: the attached note's open comments ride every turn (SDK 1.105).
        openCommentCount: (path, vaultId) => ctx.vault.openCommentCount(path, { vaultId }),
        waitingProposals: (path, vaultId, text) => ctx.vault.waitingProposals(path, { vaultId, text }),
        resolveAssetPath: (path, vaultId) => ctx.vault.resolveAssetPath(path, vaultId === undefined ? undefined : { vaultId }),
        picturesOf: (files, taskId) => ctx.llm.picturesFor(files, taskId === undefined ? {} : { taskId }),
        pagesOf: (file, count, taskId) => ctx.llm.pagesFor(file, count, taskId === undefined ? {} : { taskId }),
        onDelta: (taskId, text) => responder.delta(taskId, text),
        onAsked: (taskId, asked) => away.asked(taskId, asked),
        onReasoning: (taskId, text) => responder.reasoning(taskId, text),
        onToolEvent: (taskId, event) =>
          responder.step(taskId, { phase: event.phase, id: event.id, name: event.name, argsJson: event.argsJson, ...(event.ok === undefined ? {} : { ok: event.ok }) }),
        onPage: (taskId, call, page) => responder.step(taskId, { phase: 'page', id: call.id, name: call.name, argsJson: call.argsJson, page }),
        askForPicture: async ({ taskId, call }, question, signal) => {
          const step = { phase: 'picture' as const, id: call.id, name: call.name, argsJson: call.argsJson };
          try {
            return await pictureCalls.ask((id) => responder.step(taskId, { ...step, picture: { ...question, id } }), signal);
          } finally {
            responder.step(taskId, step);
          }
        },
        memory: { of: ctx.memory, project: turnWorkspace },
        filing: () => ctx.vault.filing,
        tasksTool: (access, onPrivate, ownVaults, foreign) => {
          // Live at call time: the tasks plugin can (de)activate between
          // asks only via an app restart, but the getter keeps the engine
          // decoupled from the registration order.
          const index = ctx.tasks.queryProvider();
          if (index === null) {
            return null;
          }
          // req-817: the tasks of a folder that is not released are not hers to see — the index is asked
          // through the gate, so `tasks_list` and the task block answer from released folders only.
          // H1 (round 3): and a task of a note the read deny list holds back is not listed either. Round 4: by the one
          // rule of the vault tool set's `tasks_list` (Never read, a conversation's record, the app's own folders), and
          // under the turn's right (H3).
          const vaultIds = async (): Promise<string[]> => (await vaultInfos()).map((vault) => vault.id).filter((id) => ownVaults.has(id));
          const gated = async (): Promise<TaskQueryProvider> => {
            const vaults = await vaultInfos();
            const chatsDirOf = (vaultId: string): string => vaults.find((vault) => vault.id === vaultId)?.chatsDir ?? DEFAULT_CHATS_DIR;
            return gatedTasks(index, access, vaultIds, heldTask({ denyList: true, protectAppFolders: true, chatsDirOf }));
          };
          const provider: TaskQueryProvider = {
            query: async (opts) => {
              const records = await (await gated()).query(opts);
              // The conversation binding: a task shown from a Private folder means the turn read one.
              const right = records.length === 0 ? undefined : await access().catch(() => undefined);
              if (records.some((record) => fromPrivate(right, record.vaultId, record.path))) {
                await onPrivate();
              }
              const names = right?.foreign === undefined ? new Map<string, string>() : await vaultNames();
              await foreign.note(records.flatMap(({ vaultId, path: at }) => {
                const folder = foreignFolderOf(right, vaultId, at);
                return folder === null ? [] : [foreignLabel(names.get(vaultId) ?? vaultId, folder)];
              }));
              return records;
            },
            setDone: (task, done) => index.setDone(task, done),
            whenIndexed: (vaultId) => gatedTasks(index, access, vaultIds).whenIndexed!(vaultId),
            unread: async (vaultId) => (await gated()).unread!(vaultId),
          };
          const vaultNames = async (): Promise<ReadonlyMap<string, string>> =>
            new Map((await vaultInfos()).map((vault) => [vault.id, vault.name]));
          return {
            spec: TASKS_LIST_SPEC,
            run: async (argsJson, signal) => {
              const names = await vaultNames();
              return runTasksListTool(provider, argsJson, { signal, vaultName: (id) => names.get(id) ?? id });
            },
            query: (opts) => provider.query(opts),
          };
        },
        // Live at call time too: the folder is user-configurable
        // (Settings → Workspace), and a fresh bundle carries its current
        // name in the tool descriptions.
        // The conversation binding: a turn refused before anything is sent fails with the catalog's sentence.
        sentence: (key) => ctx.i18n.t(key),
        // req-684: the `build` tool's work is the desk's — the renderer's hand-over seam runs the bar's Build.
        build: (request, signal) => buildRelay.request(request, signal),
        proposeView: (proposal, signal) => viewRelay.check(proposal, signal),
        opener: new Opener({ abilities: ctx.abilities, window: openRelay, workspaceId: turnWorkspace, line: (name) => ctx.i18n.t('assistant.open.line', { name }) }),
        skillDraft: (access, mayReadPrivate, read) => skillDraftOf(ctx, { access, mayReadPrivate, ...read }),
        templateTools: (access, onPrivate, mayReadPrivate, { bound, foreign }) => {
          // The library of the turn's project, also for a change whose question is answered after a switch.
          const home = ctx.conversations.turnProject()?.vaults.find((vault) => vault.active);
          const at = home === undefined ? {} : { vaultId: home.id };
          return createTemplateTools({
            templatesDir: () => ctx.appConfig.get().templates?.dir,
            promptsDir: () => ctx.appConfig.get().templates?.promptsDir,
            listMarkdownFiles: () => ctx.vault.listMarkdownFiles(at),
            read: (path) => ctx.vault.read(path, at),
            // What he sees and what is compared after his answer is the open tab's text, unsaved words included.
            current: async (path) => (await ctx.vault.openTab(path, at))?.content ?? ctx.vault.read(path, at),
            // D-274: a model's template write or delete never lands outside the vault through a folder link.
            writeAnnounced: (path, content) => ctx.vault.writeAnnounced(path, content, { ...at, insideOnly: true }),
            remove: async (path) => ctx.vault.delete(path, { ...at, insideOnly: true }),
            landingRefusal: (path) => ctx.vault.landingRefusal(path, at),
            rule: () => templateRule(ctx.appConfig.get().tools),
            confirm: (request, signal) => ctx.vault.confirmWrite(request, signal),
            // ADR-0071: a model's deletion is always asked.
            confirmDelete: (request, signal) => ctx.vault.confirmWrite(request, signal),
            // ADR-0152: and every change after text from others.
            foreign: foreign.sources,
            // ADR-0141: the template library is judged by the one read point, under the turn's reader.
            ...templateJudging({ judgeRead: hostReadJudge(ctx.vault), access, active: async () => home ?? (await vaultInfos()).find((vault) => vault.active), mayReadPrivate, onPrivate, onForeign: foreign.note, bound, landing: (path) => ctx.vault.landingOf?.(path, at) ?? Promise.resolve(path) }),
          });
        },
      },
    );

    // -- the panel's task block (SDK 1.11) -----------------------------------
    // Fence rows carry identity; the LIVE done/due state hydrates from the
    // task provider at render time (ADR-0055's fresh-hydration rule). The
    // checkbox toggle goes through the provider's setDone — the tasks
    // plugin owns the line grammar, the assistant never edits task lines
    // itself.
    ctx.ipc.handle('tasks:hydrate', (payload) => {
      const { records } = (payload ?? {}) as { records?: unknown };
      if (!Array.isArray(records)) {
        throw new Error('malformed tasks:hydrate payload');
      }
      const provider = ctx.tasks.queryProvider();
      if (provider === null) {
        return records as readonly SdkTaskRecord[];
      }
      return provider
        .query({ includeDone: true })
        .then((current) => hydrateTaskRecords(records as readonly SdkTaskRecord[], current));
    });

    ctx.ipc.handle('tasks:setDone', (payload) => {
      const { task, done } = (payload ?? {}) as { task?: unknown; done?: unknown };
      if (typeof task !== 'object' || task === null || typeof done !== 'boolean') {
        throw new Error('malformed tasks:setDone payload');
      }
      const provider = ctx.tasks.queryProvider();
      if (provider === null) {
        throw new Error('The task index is not available.');
      }
      return provider.setDone(task as SdkTaskRecord, done);
    });

    ctx.ipc.handle('chat:buildResult', (payload) => buildRelay.settle(payload));
    // ADR-0177: what the owner said on the card of a page that waits; false: it waits no more.
    ctx.ipc.handle('chat:pageAnswer', (payload) => {
      const { need, answer } = (payload ?? {}) as { need?: unknown; answer?: unknown };
      return typeof need === 'string' && (answer === 'continue' || answer === 'skip' || answer === 'own-app') && ctx.webTabs.answer(need, answer);
    });
    // ADR-0190: an answer as it may stand in a note; null: it would load something from the web.
    ctx.ipc.handle('chat:noteText', (payload) => {
      const allowed = linkedPictures('', typeof payload === 'string' ? payload : '');
      return 'text' in allowed ? allowed.text : null;
    });
    // ADR-0190: what the owner said about a picture; false: nothing waits for it any more.
    ctx.ipc.handle('chat:pictureAnswer', (payload) => {
      const { id, insert } = (payload ?? {}) as { id?: unknown; insert?: unknown };
      const settle = typeof insert === 'boolean' ? pictureCalls.take(id) : undefined;
      settle?.(insert === true);
      return settle !== undefined;
    });
    ctx.ipc.handle(DESK_ANSWERED, (payload) => deskAnswers.settle(payload));
    ctx.ipc.handle('chat:viewResult', (payload) => viewRelay.settle(payload));
    // A window that starts, or starts over, answers no call from before: none of them waits any longer.
    // The window keeps the id it gets back and sends it with each of his messages.
    ctx.ipc.handle('chat:windowStarted', (_payload, windowId) => {
      openRelay.windowStarted();
      buildRelay.windowStarted();
      viewRelay.windowStarted();
      pictureCalls.windowStarted();
      deskAnswers.windowStarted();
      return windowId;
    });
    ctx.ipc.handle('chat:openResult', (payload) => openRelay.settle(payload));

    // req-945: the chat list, a note's read (with the manifests, the responder's annotations) and its truncation are
    // the base's (`conversation:chats:*`).

    // req-686 (board P1): Build pressed on the bar puts its line into the chat open in the panel — or a new chat
    // when none is — so the proposal card appears there, as if "build it" had been said. A turn of Pia's with no
    // words and the build in its meta; never part of a model's history (an empty answer is skipped by the replay).
    ctx.ipc.handle('chat:appendBuild', async (payload) => {
      const { path, ticket, note } = shape(payload) as { path?: unknown; ticket?: unknown; note?: unknown };
      if ((path !== null && typeof path !== 'string') || typeof ticket !== 'string' || ticket === '') {
        throw new Error('malformed chat:appendBuild payload');
      }
      let chatPath = path;
      if (chatPath === null) {
        const config = ctx.appConfig.get();
        chatPath = await chatStore.create({
          text: typeof note === 'string' ? `Build ${note.split('/').pop() ?? note}` : 'Build',
          provider: config.llm.provider,
          model: config.llm.model || null,
        });
      }
      await chatStore.append(chatPath, {
        role: 'assistant',
        at: formatDateTime(new Date()),
        meta: { build: { ticket, ...(typeof note === 'string' && note !== '' ? { note } : {}) } },
        text: '',
        attachments: [],
        tool: [],
        context: [],
        contextStatus: null,
        start: 0,
      });
      return { path: chatPath };
    });

    ctx.ipc.handle('chat:attachExternal', (payload) => {
      // Files NOT yet in the vault: a native multi-select dialog, then each
      // pick is staged into the vault (images hash-named via saveAsset,
      // text files and PDFs copied name-preserving under the reference note's
      // attachments/) so the chat note's attachment links resolve and a
      // replay re-reads them like any other attachment (ADR-0048).
      const { referenceNote } = shape(payload) as { referenceNote?: unknown };
      if (typeof referenceNote !== 'string') {
        throw new Error('malformed chat:attachExternal payload');
      }
      return stageExternalFiles(ctx, referenceNote);
    });
  },
};

/**
 * Writes the seed prompts (req-481) into the active vault's prompts folder when that folder does
 * not exist and the vault was never seeded (the owner's choice A); remembers the vault so a deleted
 * file never returns.
 */
async function seedPrompts(ctx: MainPluginContext): Promise<void> {
  try {
    const active = (await ctx.vault.listVaults()).find((vault) => vault.active);
    if (active === undefined) {
      return;
    }
    const seeded = (await ctx.config.get<string[]>(SEEDED_VAULTS_KEY)) ?? [];
    if (seeded.includes(active.id)) {
      return; // D-161: a seeded vault needs no walk of its tree at every start
    }
    const dir = ctx.appConfig.get().templates.promptsDir;
    const todo = promptsToSeed(dir, folderExists(await ctx.vault.list(), dir), false);
    for (const prompt of todo) {
      await ctx.vault.writeAnnounced(prompt.path, prompt.text);
    }
    if (todo.length > 0) {
      await ctx.config.set(SEEDED_VAULTS_KEY, [...seeded, active.id]);
    }
  } catch (error) {
    ctx.log('prompts not seeded: ' + (error instanceof Error ? error.message : String(error)), 'warn');
  }
}

/** One staged external file: the vault path it landed on, and its chip kind. */
interface StagedFile {
  path: string;
  kind: 'file' | 'image';
}

/**
 * Native multi-select, then copy each pick into the vault: images through
 * the hash-named asset path, text files name-preserving and
 * uniqued against the target folder (`report.md`, `report-2.md` — also
 * across one batch). Anything neither text nor image is reported as
 * skipped. Collisions and unreadable files skip instead of failing the
 * batch — the renderer surfaces them as a quiet notice.
 */
async function stageExternalFiles(
  ctx: MainPluginContext,
  referenceNote: string,
): Promise<{ staged: StagedFile[]; skipped: string[] }> {
  const picked = await ctx.app.pickFile({
    title: 'Attach files to the chat',
    multiple: true,
    filters: [
      { name: 'Text, PDF and images', extensions: [...STAGE_DIALOG_EXTENSIONS] },
      { name: 'All files', extensions: ['*'] },
    ],
  });
  if (picked.length === 0) {
    return { staged: [], skipped: [] };
  }

  const vaultId = (await ctx.vault.listVaults()).find((vault) => vault.active)?.id ?? '';
  const targetDir = stagedAttachmentsDir(referenceNote);
  const existing = new Set(flattenFileTree(await ctx.vault.list()));
  const staged: StagedFile[] = [];
  const skipped: string[] = [];
  for (const absolute of picked) {
    const name = path.basename(absolute);
    const kind = externalFileKind(name);
    if (kind === null) {
      skipped.push(name);
      continue;
    }
    try {
      if (kind === 'image') {
        const bytes = await readFile(absolute);
        const assetPath = await ctx.vault.saveAsset(
          new Uint8Array(bytes),
          extensionOf(name),
          referenceNote,
        );
        const kept = stagedAsset(referenceNote, assetPath);
        staged.push({ path: kept, kind });
        existing.add(kept);
        continue;
      }
      const unique = uniqueStagedName(name, [...existing].map((p) => p.split('/').pop() ?? p));
      const target = `${targetDir}/${unique}`;
      if (kind === 'pdf') {
        const saved = await ctx.vault.saveAsset(new Uint8Array(await readFile(absolute)), 'pdf', referenceNote, { name: unique });
        const kept = stagedAsset(referenceNote, saved);
        ctx.vault.announceChanges({ vaultId, changedPaths: [kept] });
        staged.push({ path: kept, kind: 'file' });
        existing.add(kept);
        continue;
      }
      await ctx.vault.writeAnnounced(target, await readFile(absolute, 'utf8'));
      staged.push({ path: target, kind });
      existing.add(target);
    } catch {
      skipped.push(name);
    }
  }
  return { staged, skipped };
}

/** The dialog filter union — staging itself routes per file via `externalFileKind`. */
const STAGE_DIALOG_EXTENSIONS = [
  ...'pdf md markdown mdx txt csv json ts js py c h cpp cs xml yaml yml log'.split(' '),
  ...'png jpg jpeg webp gif'.split(' '),
];

function shape(payload: unknown): Record<string, unknown> {
  return (payload ?? {}) as Record<string, unknown>;
}

export default plugin;
