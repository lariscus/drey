/**
 * The plugin's main side behind its IPC (req-638): status, pictures,
 * properties, renders, files, the project file, and the two questions it
 * puts to the renderer — an approval and a ticket hand-over — as pending
 * answers by id.
 */
import path from 'node:path';
import type { ApprovalAnswer } from '../shared/approvals';
import { ApprovalPolicy } from '../shared/approvals';
import type strings from '../strings.en.json';
import type { PictureView, ProjectView, PropsView, StatusView } from '../shared/ipc';
import { PROJECT_FILE_PATH, projectFileFrom } from '../shared/project-file';
import { propRows } from '../shared/props-view';
import { MIN_PROTOCOL, isAddonProperty } from '../shared/protocol';
import { TOOL } from '../shared/tools';
import { BlenderService, type BlenderStatus, type UnusableStatus } from './blender-service';
import { findBlender, openInBlender } from './blender-program';
import { ImageStore, pngPicture, type BlenderPicture } from './image-store';
import type { ProjectContext, VaultFile } from './project-context';
import { ToolRunner, type ApprovalQuestion, type ToolCaller } from './tool-runner';
import { WindowQuestions } from './window-questions';

export interface BridgePorts {
  emit(event: string, data: unknown): void;
  announce(vaultId: string, paths: readonly string[]): void;
  /** ADR-0141: a new vault file through the base's write path and its guards (`ctx.vault`); rejects when the file exists. */
  createFile(vaultId: string, path: string, content: string): Promise<void>;
  /** ADR-0141 rule 3 for a render of a bound conversation (`ToolRunnerPorts.privateAsks` / `.confirmPrivate`). */
  privateAsks(file: VaultFile): Promise<boolean>;
  confirmPrivate(file: VaultFile, signal?: AbortSignal): Promise<boolean>;
  /** `ToolRunnerPorts.confirmCall`. */
  confirmCall(call: { readonly tool: string; readonly args: Readonly<Record<string, unknown>>; readonly foreign: readonly string[]; readonly signal?: AbortSignal }): Promise<string | null>;
  /** {@link WindowQuestions}: calls `gone` when the window goes; null when there is none. */
  watchWindow(gone: () => void): (() => void) | null;
  /** Whether the connection Settings hold now may read *Private*: files the owner sends from the Files menu are judged for it. */
  readsPrivate(): boolean;
  /** The owner sent a file from a *Private* folder into Blender: the Blender conversation is bound. */
  readPrivate(): void;
  /** A catalog string (`ctx.i18n`). */
  text(key: StringKey, params?: Readonly<Record<string, string | number>>): string;
}

type StringKey = keyof typeof strings;

function viewOf(picture: BlenderPicture, unsent: boolean): PictureView {
  return { src: `data:${picture.mediaType};base64,${picture.base64}`, source: picture.source, at: picture.at, path: picture.path, unsent };
}

/** The newest picture as the window gets it, with the one that waits for Pia where that is another; null for none. */
export function pictureView({ current, unsent }: ImageStore): PictureView | null {
  if (current === null) {
    return null;
  }
  const view = viewOf(current, unsent === current);
  return unsent === null || unsent === current ? view : { ...view, waiting: viewOf(unsent, true) };
}

/** Why nothing is sent to this Blender, in the words of the panel. */
function unusableText(text: BridgePorts['text'], status: UnusableStatus): string {
  if (status.state === 'offline') {
    return text('blender_bridge.error.offline', { address: status.address, reason: status.reason });
  }
  const c = status.compatibility;
  const why = c.kind === 'missing' ? text('blender_bridge.incompatible.missing', { commands: c.commands.join(', ') }) : text('blender_bridge.incompatible.detail', { protocol: status.info.protocol, needs: MIN_PROTOCOL });
  return `${text('blender_bridge.incompatible.text')} ${why}`;
}

function statusView(status: BlenderStatus, sharesFiles: boolean): StatusView {
  if (status.state === 'offline') {
    return status;
  }
  if (status.state === 'connected') {
    return { state: 'connected', address: status.address, blender: status.info.blenderVersion, addon: `${status.info.name} ${status.info.addonVersion}`, protocol: status.info.protocol, tested: status.compatibility.kind === 'tested', sharesFiles };
  }
  const c = status.compatibility;
  return { state: 'incompatible', address: status.address, protocol: status.info.protocol, needs: MIN_PROTOCOL, missing: c.kind === 'missing' ? c.commands : [] };
}

export class BlenderBridge {
  readonly images = new ImageStore();
  readonly approvals = new ApprovalPolicy();
  readonly blender: BlenderService;
  readonly runner: ToolRunner;
  readonly questions: WindowQuestions;

  constructor(
    private readonly project: ProjectContext,
    private readonly ports: BridgePorts,
  ) {
    this.questions = new WindowQuestions(ports);
    this.blender = new BlenderService(() => project.connectorNow(), {
      unusable: (status) => unusableText(ports.text, status),
      restarted: () => ports.text('blender_bridge.error.restarted'),
      elsewhere: (address) => ports.text('blender_bridge.error.elsewhere', { address }),
      exited: (code) => ports.text('blender_bridge.error.exited', { code }),
      noPicture: (address) => ports.text('blender_bridge.error.no_picture', { address }),
    });
    this.runner = new ToolRunner(this.blender, project, this.images, this.approvals, {
      ask: (question, signal) => this.ask(question, signal),
      makeTicket: async (ticket, signal) => (await this.questions.ask<boolean>('ticket', ticket, [true, false], signal)) === true,
      confirmCall: (call) => ports.confirmCall(call),
      announce: (vaultId, file) => ports.announce(vaultId, [file]),
      privateAsks: (file) => ports.privateAsks(file),
      confirmPrivate: (file, signal) => ports.confirmPrivate(file, signal),
    });
    this.images.onChange(() => ports.emit('picture', pictureView(this.images)));
  }

  async status(): Promise<StatusView> {
    await this.project.refresh();
    const view = statusView(await this.blender.status(), this.blender.sharesFiles);
    if (view.state !== 'connected') {
      this.approvals.forget();
    }
    this.ports.emit('status', view);
    return view;
  }

  async look(maxSize = 1024): Promise<PictureView> {
    const isPrivate = await this.blender.holdsPrivate();
    this.images.show(pngPicture(await this.blender.look(maxSize), 'viewport', null, isPrivate));
    return pictureView(this.images)!;
  }

  dropPicture(base64: string, mediaType: string): PictureView {
    this.images.put({ base64, mediaType, source: 'dropped', at: new Date().toISOString(), path: null, private: false });
    return pictureView(this.images)!;
  }

  async props(scene: string | null): Promise<PropsView> {
    await this.project.refresh();
    const report = await this.blender.props(scene ?? this.project.project.scene);
    return { scene: report.scene, scenes: report.scenes, rows: propRows(report.props, this.project.project.props) };
  }

  async setProp(name: string, value: boolean | number | string, scene: string | null): Promise<PropsView> {
    if (isAddonProperty(name)) {
      throw new Error('The add-on\x27s own settings are not changed from Drey.');
    }
    await this.blender.setProp(scene ?? this.project.project.scene, name, value);
    return this.props(scene);
  }

  async setScene(scene: string): Promise<PropsView> {
    await this.blender.setActiveScene(scene);
    return this.props(scene);
  }

  async proofRender(): Promise<PictureView> {
    const result = await this.runner.run(TOOL.renderProof, {}, this.owner());
    if (result.startsWith('Error:')) {
      throw new Error(result.slice(7).trim());
    }
    return pictureView(this.images)!;
  }

  async runFile(vaultId: string | null, file: string): Promise<string> {
    await this.project.refresh();
    return this.runner.run(TOOL.runScript, { path: this.sameVault(vaultId, file) }, this.owner());
  }

  async importFile(vaultId: string | null, file: string): Promise<string> {
    await this.project.refresh();
    return this.runner.run(TOOL.import, { path: this.sameVault(vaultId, file) }, this.owner());
  }

  async openBlend(vaultId: string | null, file: string): Promise<true> {
    await this.project.refresh();
    const resolved = this.project.resolve(file, vaultId ?? this.project.vaultId);
    const program = await findBlender(this.project.blenderProgram());
    if (resolved === null || program === null) {
      throw new Error(resolved === null ? `Not a file in the workspace: ${file}` : 'Blender was not found. Choose the program in Settings → Blender.');
    }
    await openInBlender(program, resolved.absolute);
    return true;
  }

  async projectView(): Promise<ProjectView> {
    await this.project.refresh();
    const p = this.project.project;
    const exists = p.blend !== null || p.scene !== null || p.props.length > 0 || p.body !== '';
    return { exists, path: PROJECT_FILE_PATH, blend: p.blend, scene: p.scene };
  }

  /** Writes `.drey/blender.md` from the open scene; never over an existing file. */
  async createProject(): Promise<ProjectView> {
    const target = this.project.resolve(PROJECT_FILE_PATH);
    if (target === null) {
      throw new Error('There is no folder to put the project file in.');
    }
    const seed = await this.blender.projectSeed();
    const text = projectFileFrom(seed.file === '' ? null : path.basename(seed.file), seed.scene, seed.props.filter((p) => p.type !== undefined).map((p) => ({ name: p.name, type: p.type })));
    await this.ports.createFile(target.vaultId, target.path, text);
    return this.projectView();
  }

  /** The renderer's answer to an approval or a ticket hand-over. */
  answer(id: string, value: unknown): true {
    this.questions.answer(id, value);
    return true;
  }

  private sameVault(vaultId: string | null, file: string): string {
    if (vaultId !== null && vaultId !== this.project.vaultId) {
      throw new Error('Only files of the active folder can go to Blender.');
    }
    return file;
  }

  /** The owner in a panel or the Files menu. */
  private owner(): ToolCaller {
    return { bound: false, mayReadPrivate: this.ports.readsPrivate(), project: this.project.project, readPrivate: () => this.ports.readPrivate(), current: () => true };
  }

  private async ask({ kind, path: file, code, privateRead, foreign, blender }: ApprovalQuestion, signal?: AbortSignal): Promise<ApprovalAnswer> {
    const request = { kind, subject: file, code, address: this.blender.address, blender, ...(privateRead ? { privateRead: true } : {}), ...(foreign.length > 0 ? { foreign } : {}) };
    const known: readonly ApprovalAnswer[] = kind === 'execute' && !privateRead && foreign.length === 0 ? ['once', 'always', 'deny'] : ['once', 'deny'];
    return (await this.questions.ask('approval', request, known, signal)) ?? 'deny';
  }
}
