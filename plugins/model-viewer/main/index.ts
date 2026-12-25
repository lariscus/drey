import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { shell } from 'electron';
import type { MainPluginContext, MainPluginModule } from '../../../shared/plugin-api';
import { openFile } from '../../../shared/node/open-file';
import { userEnvironment } from '../../../shared/node/program-search';
import { extensionOf, normalizeExtension } from '../shared/formats';
import { blendThumbnail } from './blend-reader';
import { isOwnKind, mayOpenInDefault } from './openable';
import { ProgramStore } from './program-store';

/**
 * The 3D models plugin's main side (req-637): what the sandboxed renderer
 * cannot do itself — a file's size and date, handing a file to Windows'
 * default program (`openFile`, ADR-0066) or to the program the user
 * chose for its extension (kept on this side, `ProgramStore`),
 * showing it in File Explorer, the program picker, and the thumbnail of a
 * .blend. Every method takes a vault path and resolves it through
 * `ctx.vault.resolveAssetPath`, so nothing outside a vault is touched.
 *
 * NOTE: never name the top-level export `module` (see the ocr plugin).
 */

interface FileRequest {
  readonly vaultId?: string | null;
  readonly path: string;
}

function fileRequest(ctx: MainPluginContext, payload: unknown): FileRequest {
  const record = (payload ?? {}) as Record<string, unknown>;
  if (typeof record['path'] !== 'string' || record['path'] === '') {
    throw new Error(ctx.i18n.t('model_viewer.main.path_required'));
  }
  return { path: record['path'], vaultId: typeof record['vaultId'] === 'string' ? record['vaultId'] : null };
}

function absolute(ctx: MainPluginContext, request: FileRequest): string {
  const resolved = ctx.vault.resolveAssetPath(request.path, request.vaultId ? { vaultId: request.vaultId } : undefined);
  if (resolved === null) {
    throw new Error(ctx.i18n.t('model_viewer.main.not_in_vault', { path: request.path }));
  }
  return resolved;
}

/** Only an existing .exe is started (Windows refuses .bat/.cmd without a shell, and a shell is never used). */
async function checkedProgram(ctx: MainPluginContext, program: string | null): Promise<string> {
  if (program === null || !path.isAbsolute(program)) {
    throw new Error(ctx.i18n.t('model_viewer.main.program_missing'));
  }
  if (process.platform === 'win32' && path.extname(program).toLowerCase() !== '.exe') {
    throw new Error(ctx.i18n.t('model_viewer.main.not_program', { program }));
  }
  const info = await stat(program).catch(() => null);
  if (info === null || !info.isFile()) {
    throw new Error(ctx.i18n.t('model_viewer.main.program_not_found', { program }));
  }
  return program;
}

function extensionRequest(ctx: MainPluginContext, payload: unknown): string {
  const raw = ((payload ?? {}) as Record<string, unknown>)['extension'];
  const extension = typeof raw === 'string' ? normalizeExtension(raw) : null;
  if (extension === null) {
    throw new Error(ctx.i18n.t('model_viewer.main.extension_required'));
  }
  return extension;
}

/** The program dialog; null when it is cancelled. */
async function askProgram(ctx: MainPluginContext, windowId: number): Promise<string | null> {
  const [program] = await ctx.app.pickFile({
    title: ctx.i18n.t('model_viewer.open_with.choose_title'),
    filters: process.platform === 'win32' ? [{ name: ctx.i18n.t('model_viewer.open_with.programs'), extensions: ['exe'] }] : [],
    windowId,
  });
  return program ?? null;
}

/** Asks once per kind the plugin does not know itself: the list of kinds shown is a setting the window can write. */
async function mayDefaultOpen(ctx: MainPluginContext, programs: ProgramStore, extension: string, windowId: number): Promise<boolean> {
  if (isOwnKind(extension) || (await programs.opensInDefault(extension))) {
    return true;
  }
  const answer = await ctx.app.ask({
    message: ctx.i18n.t('model_viewer.open_default.ask', { ext: extension }),
    detail: ctx.i18n.t('model_viewer.open_default.ask_detail'),
    buttons: [ctx.i18n.t('model_viewer.open_default.ask_open'), ctx.i18n.t('model_viewer.open_default.ask_cancel')],
    cancel: 1,
    windowId,
  });
  if (answer !== 0) {
    return false;
  }
  await programs.letDefaultOpen(extension).catch((error: unknown) => ctx.log(`the answer was not kept: ${String(error)}`, 'warn'));
  return true;
}

/** The window names a file or an extension, never a program: what is started was chosen in the dialog here. */
function registerPrograms(ctx: MainPluginContext, programs: ProgramStore): void {
  ctx.ipc.handle('programs', () => programs.list());

  ctx.ipc.handle('chooseProgram', async (payload, windowId) => {
    const extension = extensionRequest(ctx, payload);
    const program = await askProgram(ctx, windowId);
    return program === null ? null : programs.remember(extension, program);
  });

  ctx.ipc.handle('removeProgram', (payload) => programs.forget(extensionRequest(ctx, payload)));

  ctx.ipc.handle('openWith', async (payload) => {
    const request = fileRequest(ctx, payload);
    const file = absolute(ctx, request);
    const program = await checkedProgram(ctx, await programs.programFor(request.path));
    // The program is its own application: it outlives Drey and gets no console of ours.
    const child = spawn(program, [file], { detached: true, stdio: 'ignore', windowsHide: false, cwd: path.dirname(file), env: userEnvironment() });
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', () => resolve());
      child.once('error', (error) => reject(error));
    });
    child.unref();
    return true;
  });
}

const plugin: MainPluginModule = {
  activate(ctx: MainPluginContext) {
    const programs = new ProgramStore(ctx);
    registerPrograms(ctx, programs);

    ctx.ipc.handle('stat', async (payload) => {
      const info = await stat(absolute(ctx, fileRequest(ctx, payload)));
      return { size: info.size, mtimeMs: info.mtimeMs };
    });

    ctx.ipc.handle('openDefault', async (payload, windowId) => {
      const request = fileRequest(ctx, payload);
      const file = absolute(ctx, request);
      if (!mayOpenInDefault(request.path, await ctx.config.get<unknown>('infoExtensions'))) {
        throw new Error(ctx.i18n.t('model_viewer.main.kind_refused', { path: request.path }));
      }
      if (!(await mayDefaultOpen(ctx, programs, extensionOf(request.path), windowId))) {
        return false;
      }
      const failure = await openFile(file, (path) => shell.openPath(path));
      if (failure !== '') {
        throw new Error(failure);
      }
      return true;
    });

    ctx.ipc.handle('reveal', (payload) => {
      shell.showItemInFolder(absolute(ctx, fileRequest(ctx, payload)));
      return true;
    });

    ctx.ipc.handle('blendThumbnail', async (payload) => {
      const thumb = await blendThumbnail(absolute(ctx, fileRequest(ctx, payload))).catch(() => null);
      return thumb === null ? null : { width: thumb.width, height: thumb.height, rgba: Buffer.from(thumb.rgba).toString('base64') };
    });
  },
};

export default plugin;
