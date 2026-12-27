import { mkdir, readFile, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { TARGET_ID } from '../shared/thread';
import { defaultContextWindow, knownContextWindow, validContextWindows } from '../../../shared/config/schema';
import { isLocalEndpoint } from '../../../shared/config/local-endpoint';
import { TurnManifestStore } from '../../../shared/node/turn-manifest-store';
import { readsPrivate } from '../../../shared/vault-tools/access';
import type { MainPluginContext, MainPluginModule } from '../../../shared/plugin-api';
import { BlenderBridge, pictureView } from './bridge';
import { PiaTurnHost } from './pia-turn';
import { ProjectContext } from './project-context';
import { renderAsks } from './render-landing';
import { BLENDER_CONVERSATION } from './turn-record';
import { watchWindow } from './window-questions';

/**
 * The Blender bridge's main side (req-638): the connection to a running
 * Blender through the add-on *MCP for Blender* (owner decision 2026-11-29),
 * the tools, Pia's Blender conversation and the plugin's IPC
 * (`shared/ipc.ts`). Sockets and processes live only here.
 *
 * NOTE: never name the top-level export `module` (see the ocr plugin).
 */

type Payload = Record<string, unknown>;
const rec = (payload: unknown): Payload => (typeof payload === 'object' && payload !== null ? (payload as Payload) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

const THREAD_TEXTS = {
  noTools: 'blender_bridge.thread.no_tools',
  noImages: 'blender_bridge.thread.no_images',
  projectClosed: 'blender_bridge.thread.project_closed',
  scenePrivate: 'blender_bridge.thread.scene_private',
  bound: 'blender_bridge.thread.bound',
  failed: 'blender_bridge.thread.failed',
  left: 'blender_bridge.thread.left',
  busy: 'blender_bridge.thread.busy',
  name: 'blender_bridge.speaker.assistant',
} as const;

const plugin: MainPluginModule = {
  activate(ctx: MainPluginContext) {
    const project = new ProjectContext(ctx);
    // ADR-0141: the reader: Settings' connection and model, as `ctx.llm.chat` routes a turn.
    const mayRead = (): boolean => {
      const { mayReadPrivate, model } = ctx.appConfig.get().llm;
      return readsPrivate({ mayReadPrivate, model: model ?? null });
    };
    const bridge = new BlenderBridge(project, {
      emit: (event, data) => ctx.ipc.emit(event, data),
      announce: (vaultId, paths) => ctx.vault.announceChanges({ vaultId, changedPaths: [...paths] }),
      createFile: async (vaultId, file, content) => {
        const exists = await ctx.vault.read(file, { vaultId }).then(() => true, () => false);
        if (exists) {
          throw new Error(`${file} already exists.`);
        }
        await ctx.vault.writeAnnounced(file, content, { vaultId });
      },
      privateAsks: (file) =>
        renderAsks(
          {
            workspaces: () => ctx.vault.listWorkspaces(),
            ...(ctx.vault.landingOf === undefined ? {} : { landingOf: (path: string, vaultId: string) => ctx.vault.landingOf!(path, { vaultId }) }),
          },
          file,
        ),
      confirmPrivate: (file, signal) =>
        ctx.vault.confirmWrite({ path: file.path, before: '', after: ctx.i18n.t('blender_bridge.render.private_confirm'), reason: 'private-read', mode: 'create', vaultId: file.vaultId }, signal),
      confirmCall: (call) => ctx.llm.confirmCall(call),
      watchWindow: (gone) => watchWindow(ctx.app.getMainWindow(), gone),
      readsPrivate: mayRead,
      readPrivate: () => turns.bind(),
      text: (key, params) => ctx.i18n.t(key, params),
    });
    const manifests = new TurnManifestStore({
      owner: ctx.pluginId,
      root: path.join(ctx.app.userRoot, ctx.pluginId, 'turn-manifests'),
      files: {
        readFile: (file) => readFile(file, 'utf8'),
        writeFile: (file, text) => writeFile(file, text, 'utf8'),
        mkdir: async (dir) => void (await mkdir(dir, { recursive: true })),
      },
      log: (message, level) => ctx.log(message, level === 'error' ? 'warn' : level),
      spend: (report) => ctx.usage.addSpend(report),
    });
    const turns: PiaTurnHost = new PiaTurnHost(
      {
        chat: (messages, options) => ctx.llm.chat(messages, options),
        cancel: (taskId) => void ctx.llm.cancelTask(taskId),
        capabilities: () => ctx.llm.capabilities(),
        companion: () => ctx.companion.layersProvider(),
        project: (mayReadPrivate) => project.projectFor(mayReadPrivate),
        vaultId: () => project.vaultId,
        readsPrivate: mayRead,
        contextWindow: async () => {
          const config = await ctx.appConfig.get();
          return validContextWindows(config.llm.contextWindows)[config.llm.model ?? ''] ?? defaultContextWindow(config.llm.provider);
        },
        windowKnown: async () => {
          const { llm } = await ctx.appConfig.get();
          return knownContextWindow(llm, llm.model) !== null;
        },
        scenePrivate: () => bridge.blender.holdsPrivate(),
        runBlenderTool: (name, args, caller) => bridge.runner.run(name, args, caller),
        changed: (state) => ctx.ipc.emit('thread', state),
        text: (key) => ctx.i18n.t(THREAD_TEXTS[key]),
        connection: () => {
          const { provider, model, baseUrl } = ctx.appConfig.get().llm;
          return { provider, model: model ?? '', local: isLocalEndpoint(provider, baseUrl, model) };
        },
        offered: (options) => ctx.llm.toolSpecs(options).map(({ name }) => name),
        keep: (vaultId, manifest) => manifests.append(vaultId, BLENDER_CONVERSATION, manifest),
      },
      bridge.images,
    );

    ctx.conversations.registerTargetPrivacy(TARGET_ID, async (chatId) => turns.privacyOf(chatId));
    ctx.ipc.handle('status', () => bridge.status());
    ctx.ipc.handle('look', (p) => bridge.look(typeof rec(p)['maxSize'] === 'number' ? (rec(p)['maxSize'] as number) : 1024));
    ctx.ipc.handle('picture', () => pictureView(bridge.images));
    ctx.ipc.handle('clearPicture', () => (bridge.images.clear(), true));
    ctx.ipc.handle('dropPicture', (p) => bridge.dropPicture(String(rec(p)['base64'] ?? ''), String(rec(p)['mediaType'] ?? 'image/png')));
    ctx.ipc.handle('props', (p) => bridge.props(str(rec(p)['scene'])));
    ctx.ipc.handle('setProp', (p) => bridge.setProp(String(rec(p)['name'] ?? ''), rec(p)['value'] as boolean | number | string, str(rec(p)['scene'])));
    ctx.ipc.handle('setScene', (p) => bridge.setScene(String(rec(p)['scene'] ?? '')));
    ctx.ipc.handle('proofRender', async () => {
      await project.refresh();
      return bridge.proofRender();
    });
    ctx.ipc.handle('thread', () => turns.state());
    ctx.ipc.handle('send', async (p) => {
      await bridge.status();
      return turns.send(String(rec(p)['text'] ?? ''), str(rec(p)['thread']) ?? undefined, rec(p)['tickets'] === true);
    });
    ctx.ipc.handle('newThread', () => turns.reset());
    ctx.ipc.handle('approvalAnswer', (p) => bridge.answer(String(rec(p)['id']), rec(p)['answer']));
    ctx.ipc.handle('ticketDone', (p) => bridge.answer(String(rec(p)['id']), rec(p)['ok'] === true));
    ctx.ipc.handle('windowReady', () => (bridge.questions.windowReady(), true));
    ctx.ipc.handle('windowGone', () => (bridge.questions.windowGone(), true));
    ctx.ipc.handle('runFile', (p) => bridge.runFile(str(rec(p)['vaultId']), String(rec(p)['path'] ?? '')));
    ctx.ipc.handle('importFile', (p) => bridge.importFile(str(rec(p)['vaultId']), String(rec(p)['path'] ?? '')));
    ctx.ipc.handle('openBlend', (p) => bridge.openBlend(str(rec(p)['vaultId']), String(rec(p)['path'] ?? '')));
    ctx.ipc.handle('project', () => bridge.projectView());
    ctx.ipc.handle('createProject', () => bridge.createProject());
    ctx.ipc.handle('chooseProgram', async (_p, windowId) => {
      const [program] = await ctx.app.pickFile({
        title: ctx.i18n.t('blender_bridge.settings.program.choose_title'),
        filters: process.platform === 'win32' ? [{ name: ctx.i18n.t('blender_bridge.settings.program.programs'), extensions: ['exe'] }] : [],
        windowId,
      });
      return program ?? null;
    });
  },
};

export default plugin;
