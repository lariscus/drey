import { readsPrivate } from '../../../shared/vault-tools/access';
import type { MainPluginContext, MainPluginModule } from '../../../shared/plugin-api';
import { ABILITY_ID, BlenderAbility } from './blender-ability';
import { BlenderBridge, pictureView } from './bridge';
import { ProjectContext } from './project-context';
import { renderAsks } from './render-landing';
import { watchWindow } from './window-questions';

/**
 * The Blender bridge's main side (req-638): the connection to a running
 * Blender through the add-on *MCP for Blender* (owner decision 2026-11-29),
 * the tools as an ability of Pia's and the plugin's IPC
 * (`shared/ipc.ts`). Sockets and processes live only here.
 *
 * NOTE: never name the top-level export `module` (see the ocr plugin).
 */

type Payload = Record<string, unknown>;
const rec = (payload: unknown): Payload => (typeof payload === 'object' && payload !== null ? (payload as Payload) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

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
      text: (key, params) => ctx.i18n.t(key, params),
    });
    const pia = new BlenderAbility({
      runner: bridge.runner,
      blender: bridge.blender,
      project,
      text: (key) => ctx.i18n.t(key),
      openPanel: (windowId) => ctx.ipc.emitTo(windowId, 'showPanel', null),
    });
    ctx.abilities.register(pia.ability(ctx.i18n.t('blender_bridge.panel.title')));

    ctx.ipc.handle('status', () => bridge.status());
    ctx.ipc.handle('look', (p) => bridge.look(typeof rec(p)['maxSize'] === 'number' ? (rec(p)['maxSize'] as number) : 1024));
    ctx.ipc.handle('picture', () => pictureView(bridge.images));
    ctx.ipc.handle('props', (p) => bridge.props(str(rec(p)['scene'])));
    ctx.ipc.handle('setProp', (p) => bridge.setProp(String(rec(p)['name'] ?? ''), rec(p)['value'] as boolean | number | string, str(rec(p)['scene'])));
    ctx.ipc.handle('setScene', (p) => bridge.setScene(String(rec(p)['scene'] ?? '')));
    ctx.ipc.handle('proofRender', async () => {
      await project.refresh();
      return bridge.proofRender();
    });
    ctx.ipc.handle('talk', async (_none, windowId) => ctx.abilities.openChat(ABILITY_ID, await bridge.openScene(), windowId));
    ctx.ipc.handle('approvalAnswer', (p) => bridge.answer(String(rec(p)['id']), rec(p)['answer']));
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
