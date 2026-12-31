/**
 * The Blender operations of the plugin (req-638) over one connector: the
 * handshake, pictures, the scene's properties, renders, imports, scripts
 * and the model's own Python. The panels and Pia's tools both call this;
 * the connector stays replaceable (req-640).
 */
import { randomBytes } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { compatibilityOf, parseAddonInfo, readableExecError, type AddonCommand, type AddonInfo, type AddonReply, type Compatibility } from '../shared/protocol';
import * as py from '../shared/python';
import { approvedCodeProgram, importProgram, instanceProgram, type ApprovedCode, type ApprovedResult } from '../shared/python-instance';
import type { BlenderConnector } from './connector';
import { isThisComputer } from './this-computer';

/** What the panel's head and Settings' outcome line show. */
export type BlenderStatus =
  | { readonly state: 'connected'; readonly address: string; readonly info: AddonInfo; readonly compatibility: Compatibility }
  | { readonly state: 'offline'; readonly address: string; readonly reason: string }
  | { readonly state: 'incompatible'; readonly address: string; readonly info: AddonInfo; readonly compatibility: Compatibility };

export interface BlenderProp {
  readonly name: string;
  readonly type: 'bool' | 'int' | 'float' | 'enum';
  readonly label: string;
  readonly description: string;
  readonly value: boolean | number | string;
  readonly items?: readonly string[];
  readonly item_names?: readonly string[];
  readonly source: 'rna' | 'id';
}

export interface PropsReport {
  readonly scene: string;
  readonly scenes: readonly string[];
  readonly props: readonly BlenderProp[];
}

const QUICK = 15_000;
/** A render blocks Blender's main thread for as long as it takes. */
const RENDER = 30 * 60_000;
const SCRIPT = 10 * 60_000;

export class BlenderError extends Error {}

export type UnusableStatus = Exclude<BlenderStatus, { readonly state: 'connected' }>;

/** The sentences a refusal is worded in; the owner reads them in a toast, the model as a tool's answer. */
export interface BlenderWords {
  /** Blender is not there, or its add-on does not fit. */
  unusable(status: UnusableStatus): string;
  /** Another Blender than the approved one answers. */
  restarted(): string;
  /** Blender runs on another computer. */
  elsewhere(address: string): string;
  /** Blender answered, but its picture is not on this computer's disk. */
  noPicture(address: string): string;
  /** The code ended itself with `sys.exit` and a code that says failure. */
  exited(code: string): string;
}

/** The running Blender behind the address: an id that ends with its process, its version, and whether something of a *Private* folder went in. */
export interface BlenderInstance {
  readonly id: string;
  readonly version: string;
  /** The absolute path of the file open in it; '' for one never saved. */
  readonly file: string;
  readonly private: boolean;
}

/** What the plugin reads of the open file. */
export interface SceneInfo {
  readonly file: string;
  readonly active: string;
}

export class BlenderService {
  constructor(
    private readonly connector: () => BlenderConnector,
    private readonly words: BlenderWords,
  ) {}

  get address(): string {
    return this.connector().address;
  }

  /** Pictures, renders and imports go through the disk both programs see. */
  get sharesFiles(): boolean {
    return isThisComputer(this.address);
  }

  status(): Promise<BlenderStatus> {
    return this.handshake(this.connector());
  }

  private async handshake(connector: BlenderConnector): Promise<BlenderStatus> {
    try {
      const reply = await connector.call('get_addon_info', {}, QUICK);
      const info = reply.ok ? parseAddonInfo(reply.result) : null;
      if (info === null) {
        return { state: 'offline', address: connector.address, reason: reply.ok ? 'unreadable handshake' : reply.message };
      }
      const compatibility = compatibilityOf(info);
      const usable = compatibility.kind === 'tested' || compatibility.kind === 'untested';
      return usable ? { state: 'connected', address: connector.address, info, compatibility } : { state: 'incompatible', address: connector.address, info, compatibility };
    } catch (error) {
      return { state: 'offline', address: connector.address, reason: error instanceof Error ? error.message : String(error) };
    }
  }

  /** The one way to a command that does something: the add-on is asked first, and one that does not fit gets nothing. */
  private async command(command: AddonCommand, params: Readonly<Record<string, unknown>>, timeoutMs: number): Promise<AddonReply> {
    const connector = this.connector();
    const status = await this.handshake(connector);
    if (status.state !== 'connected') {
      throw new BlenderError(this.words.unusable(status));
    }
    return connector.call(command, params, timeoutMs);
  }

  /** Runs one of the plugin's own programs; resolves with what it printed, rejects with the readable error. */
  private async python(code: string, timeoutMs: number): Promise<string> {
    const reply = await this.command('execute_code', { code }, timeoutMs);
    if (!reply.ok) {
      throw new BlenderError(readableExecError(reply.message));
    }
    const result = reply.result as { result?: unknown } | null;
    return typeof result?.result === 'string' ? result.result : '';
  }

  private async program<T>(code: string, timeoutMs = QUICK): Promise<T> {
    const result = py.readResult(await this.python(code, timeoutMs));
    if (result === null) {
      throw new BlenderError('Blender ran the request but sent no result back.');
    }
    return result as T;
  }

  sceneInfo(): Promise<SceneInfo> {
    return this.program(py.sceneInfoProgram());
  }

  props(scene: string | null): Promise<PropsReport> {
    return this.program<PropsReport>(py.propsGetProgram(scene));
  }

  setProp(scene: string | null, name: string, value: boolean | number | string): Promise<{ name: string; value: unknown }> {
    return this.program(py.propSetProgram(scene, name, value));
  }

  setActiveScene(scene: string): Promise<unknown> {
    return this.program(py.setActiveSceneProgram(scene));
  }

  projectSeed(): Promise<PropsReport & { file: string }> {
    return this.program(py.projectSeedProgram());
  }

  /** The viewport as PNG bytes (the add-on's offscreen screenshot, through a temporary file). */
  async look(maxSize: number): Promise<Uint8Array> {
    this.needsSharedFiles();
    const file = path.join(os.tmpdir(), `drey-blender-${randomBytes(6).toString('hex')}.png`);
    try {
      const reply = await this.command('get_viewport_screenshot', { max_size: Math.max(256, Math.min(2048, Math.round(maxSize))), filepath: file, format: 'png' }, QUICK);
      const result = reply.ok ? (reply.result as Record<string, unknown> | null) : null;
      if (!reply.ok || (result !== null && typeof result['error'] === 'string')) {
        throw new BlenderError(reply.ok ? String(result?.['error']) : reply.message);
      }
      return await this.picture(file);
    } finally {
      await rm(file, { force: true }).catch(() => undefined);
    }
  }

  async render(args: py.RenderArgs, userView: boolean): Promise<Uint8Array> {
    this.needsSharedFiles();
    const code = userView ? py.renderUserViewProgram(args) : py.renderProofProgram(args);
    await this.program(code, RENDER);
    return this.picture(args.out);
  }

  async importFile(absolutePath: string, collection: string | null, isPrivate: boolean): Promise<{ objects: string[] }> {
    this.needsSharedFiles();
    return this.program(importProgram(absolutePath, collection, isPrivate));
  }

  /** Which running Blender answers now; an approval is given for it and {@link runApproved} runs in no other. */
  async instance(): Promise<BlenderInstance> {
    const instance = await this.program<Partial<BlenderInstance>>(instanceProgram());
    if (typeof instance.id !== 'string' || instance.id === '') {
      throw new BlenderError('Blender did not say which Blender it is, so nothing was run.');
    }
    return { id: instance.id, version: String(instance.version ?? ''), file: String(instance.file ?? ''), private: instance.private !== false };
  }

  /** Runs code the owner approved for one running Blender; resolves with what it printed. */
  async runApproved(code: ApprovedCode): Promise<string> {
    const result = await this.program<ApprovedResult>(approvedCodeProgram(code), SCRIPT);
    if (result.other !== false) {
      throw new BlenderError(this.words.restarted());
    }
    if (result.exit !== null && !result.exit.ok) {
      throw new BlenderError(`${this.words.exited(result.exit.code)}\n${result.output}`.trim());
    }
    return result.output;
  }

  private needsSharedFiles(): void {
    if (!this.sharesFiles) {
      throw new BlenderError(this.words.elsewhere(this.address));
    }
  }

  private async picture(file: string): Promise<Uint8Array> {
    try {
      return new Uint8Array(await readFile(file));
    } catch (error) {
      throw (error as NodeJS.ErrnoException).code === 'ENOENT' ? new BlenderError(this.words.noPicture(this.address)) : error;
    }
  }
}
