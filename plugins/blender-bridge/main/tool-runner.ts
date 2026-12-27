/**
 * Runs one Blender tool call of Pia's turn (req-638): arguments checked,
 * the owner asked where the policy says so, a picture kept for the next
 * message, and always a text answer — a failure starts with `Error:` and
 * says how to do better (SDK 1.23).
 */
import { createHash } from 'node:crypto';
import { isAbortError } from '../../../shared/abort';
import { HAND_OVER_BOUND } from '../../../shared/vault-tools';
import { ApprovalPolicy, scriptSubject } from '../shared/approvals';
import { isAddonProperty } from '../shared/protocol';
import { TOOL, coerceValue, parseResolution } from '../shared/tools';
import { BlenderService } from './blender-service';
import { ImageStore, pngPicture, type BlenderPicture } from './image-store';
import type { ProjectContext, VaultFile } from './project-context';
import type { ApprovalQuestion, Args, ToolCaller, ToolRunnerPorts } from './tool-runner-ports';

export type { ApprovalQuestion, ToolCaller, ToolRunnerPorts } from './tool-runner-ports';

/** What the model reads when the owner declined saving a render of a bound conversation. */
export const RENDER_DECLINED = 'Error: the owner declined saving the render: this conversation read a private folder, and the render would land outside it. Nothing was rendered.';

/** What a call of an ended conversation answers. */
export const CONVERSATION_ENDED = 'Error: this conversation has ended.';

const s = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const n = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** A refusal as a tool's answer: every failure starts with `Error:`. */
const asError = (text: string): string => (text.startsWith('Error:') ? text : `Error: ${text}`);

export class ToolRunner {
  constructor(
    private readonly blender: BlenderService,
    private readonly project: ProjectContext,
    private readonly images: ImageStore,
    private readonly approvals: ApprovalPolicy,
    private readonly ports: ToolRunnerPorts,
  ) {}

  async run(name: string, args: Args, caller: ToolCaller): Promise<string> {
    try {
      return await this.dispatch(name, args, caller);
    } catch (error) {
      if (caller.signal?.aborted === true && isAbortError(error)) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      return `Error: ${message}`;
    }
  }

  private dispatch(name: string, args: Args, caller: ToolCaller): Promise<string> {
    switch (name) {
      case TOOL.sceneInfo:
        return this.blender.sceneInfo().then((info) => JSON.stringify(info));
      case TOOL.look:
        return this.look(n(args['max_size'], 1024), caller);
      case TOOL.renderProof:
        return this.renderProof(args, caller);
      case TOOL.renderUserView:
        return this.renderUserView(n(args['width'], 1280), caller);
      case TOOL.propsGet:
        return this.blender.props(s(args['scene']) ?? caller.project.scene).then((report) => JSON.stringify(report));
      case TOOL.setProp:
        return this.setProp(args, caller);
      case TOOL.runScript:
        return this.runScript(String(args['path'] ?? ''), caller);
      case TOOL.import:
        return this.importFile(String(args['path'] ?? ''), s(args['collection']), caller);
      case TOOL.execute:
        return this.execute(String(args['code'] ?? ''), caller);
      case TOOL.makeTicket:
        return this.makeTicket(args, caller);
      default:
        return Promise.resolve(`Error: unknown tool ${name}.`);
    }
  }

  private async look(maxSize: number, caller: ToolCaller): Promise<string> {
    const isPrivate = await this.showsPrivate(caller);
    const picture = pngPicture(await this.blender.look(maxSize), 'viewport', null, isPrivate);
    return this.keep(picture, caller, 'The viewport picture is attached to the next message.');
  }

  /** Whether a picture taken now may show something of a *Private* folder; asked before it is taken. */
  private async showsPrivate(caller: ToolCaller): Promise<boolean> {
    return caller.bound || (await this.blender.holdsPrivate());
  }

  private keep(picture: BlenderPicture, caller: ToolCaller, answer: string): string {
    if (!caller.current()) {
      return CONVERSATION_ENDED;
    }
    this.images.put(picture);
    return answer;
  }

  /** Null when the render may be saved at `target`; the refusal when the owner declined it (rule 3). */
  private async privateRefusal(target: VaultFile, { bound, signal }: ToolCaller): Promise<string | null> {
    if (!bound || !(await this.ports.privateAsks(target))) {
      return null;
    }
    return (await this.ports.confirmPrivate(target, signal)) ? null : RENDER_DECLINED;
  }

  private async renderProof(args: Args, caller: ToolCaller): Promise<string> {
    const target = this.project.proofTarget('proof', caller.project);
    if (target === null) {
      return 'Error: there is no vault to save the render in.';
    }
    const refused = await this.privateRefusal(target, caller);
    if (refused !== null) {
      return refused;
    }
    const proof = caller.project.proof;
    const isPrivate = await this.showsPrivate(caller);
    const res = parseResolution(args['res']) ?? { width: proof.width, height: proof.height };
    const bytes = await this.blender.render({ scene: s(args['scene']) ?? caller.project.scene, camera: s(args['camera']) ?? proof.camera, width: res.width, height: res.height, out: target.absolute }, false);
    this.ports.announce(target.vaultId, target.path);
    return this.keep(pngPicture(bytes, 'render', target.path, isPrivate), caller, `Rendered to ${target.path}; the picture is attached to the next message.`);
  }

  private async renderUserView(width: number, caller: ToolCaller): Promise<string> {
    const target = this.project.proofTarget('view', caller.project);
    if (target === null) {
      return 'Error: there is no vault to save the render in.';
    }
    const refused = await this.privateRefusal(target, caller);
    if (refused !== null) {
      return refused;
    }
    const isPrivate = await this.showsPrivate(caller);
    const bytes = await this.blender.render({ scene: caller.project.scene, camera: null, width: Math.max(256, Math.min(4096, Math.round(width))), height: 0, out: target.absolute }, true);
    this.ports.announce(target.vaultId, target.path);
    return this.keep(pngPicture(bytes, 'user-view', target.path, isPrivate), caller, `Rendered the owner's view to ${target.path}; the picture is attached to the next message.`);
  }

  private async setProp(args: Args, caller: ToolCaller): Promise<string> {
    const { project } = caller;
    const name = s(args['name']);
    if (name === null) {
      return 'Error: name is required — call blender_props_get for the names.';
    }
    if (isAddonProperty(name)) {
      return 'Error: the add-on\x27s own settings are not changed from Drey.';
    }
    const scene = s(args['scene']) ?? project.scene;
    const report = await this.blender.props(scene);
    const prop = report.props.find((p) => p.name === name);
    if (prop === undefined) {
      return `Error: the scene "${report.scene}" has no property "${name}". Properties: ${report.props.map((p) => p.name).join(', ') || 'none'}.`;
    }
    const value = coerceValue(prop.type, args['value'], prop.items ?? project.props.find((p) => p.name === name)?.values ?? []);
    if (!value.ok) {
      return value.error;
    }
    const refused = await this.refusedCall(TOOL.setProp, { scene: report.scene, name, value: value.value }, caller);
    if (refused !== null) {
      return refused;
    }
    const set = await this.blender.setProp(scene, name, value.value);
    return `${set.name} is now ${JSON.stringify(set.value)}.`;
  }

  private async runScript(vaultPath: string, caller: ToolCaller): Promise<string> {
    const file = this.project.resolve(vaultPath);
    if (file === null || !file.path.toLowerCase().endsWith('.py')) {
      return 'Error: give the vault path of a .py file in the active vault.';
    }
    const verdict = await this.project.judge(file, caller.mayReadPrivate);
    if (verdict.closed !== null) {
      return asError(verdict.closed);
    }
    const others = verdict.foreign === undefined ? [] : [verdict.foreign];
    // What is asked about is what runs: the content read here is sent, not the path.
    const source = await this.project.readText(file);
    const subject = scriptSubject(file.vaultId, file.path, createHash('sha256').update(source).digest('hex'));
    const instance = await this.approved({ kind: 'script', path: file.path, code: source.replace(/^\uFEFF/, ''), privateRead: caller.bound || verdict.private, foreign: [...(caller.foreign ?? []), ...others] }, subject, caller.signal);
    if (instance === null) {
      return 'Error: the owner declined to run this script.';
    }
    if (!caller.current()) {
      return CONVERSATION_ENDED;
    }
    if (verdict.private) {
      caller.readPrivate();
    }
    caller.readForeign?.(others);
    const output = await this.blender.runApproved({ instance, source: source.replace(/^\uFEFF/, ''), file: file.absolute, private: caller.bound || verdict.private });
    return output.trim() === '' ? `${file.path} ran.` : `${file.path} ran and printed:\n${output.slice(-4000)}`;
  }

  /** After text from others was read, the owner is asked with all that the call hands on; null: it may go on. */
  private async refusedCall(tool: string, args: Args, caller: ToolCaller): Promise<string | null> {
    const foreign = caller.foreign ?? [];
    const refused = foreign.length === 0 ? null : await this.ports.confirmCall({ tool, args, foreign, ...(caller.signal === undefined ? {} : { signal: caller.signal }) });
    return refused ?? (caller.current() ? null : CONVERSATION_ENDED);
  }

  /** The Blender the code may run in, once the owner allowed it there; null when they declined. */
  private async approved(question: Omit<ApprovalQuestion, 'blender'>, subject: string, signal: AbortSignal | undefined): Promise<string | null> {
    const instance = await this.blender.instance();
    const connection = `${this.blender.address}#${instance.id}`;
    const { kind } = question;
    // Asked every time, and no answer stands for the next one.
    const everyTime = question.privateRead || question.foreign.length > 0;
    if (!this.approvals.needsAsk(connection, kind, subject, everyTime)) {
      return instance.id;
    }
    const answer = await this.ports.ask({ ...question, blender: instance.version }, signal);
    return this.approvals.record(connection, kind, subject, answer, everyTime) ? instance.id : null;
  }

  private async importFile(vaultPath: string, collection: string | null, caller: ToolCaller): Promise<string> {
    const file = this.project.resolve(vaultPath);
    if (file === null || !/\.(gltf|glb|fbx|obj)$/i.test(file.path)) {
      return 'Error: give the vault path of a .gltf, .glb, .fbx or .obj file.';
    }
    const verdict = await this.project.judge(file, caller.mayReadPrivate);
    if (verdict.closed !== null) {
      return asError(verdict.closed);
    }
    if (verdict.private) {
      caller.readPrivate();
    }
    if (verdict.foreign !== undefined) {
      caller.readForeign?.([verdict.foreign]); // its names of objects are text too
    }
    const result = await this.blender.importFile(file.absolute, collection, verdict.private);
    return `Imported ${file.path}: ${result.objects.join(', ') || 'no new objects'}.`;
  }

  private async execute(code: string, caller: ToolCaller): Promise<string> {
    if (code.trim() === '') {
      return 'Error: code is empty.';
    }
    const instance = await this.approved({ kind: 'execute', path: '', code, privateRead: caller.bound, foreign: caller.foreign ?? [] }, '', caller.signal);
    if (instance === null) {
      return 'Error: the owner declined to run this code. Ask what they want instead, or use blender_set_prop / blender_run_script.';
    }
    if (!caller.current()) {
      return CONVERSATION_ENDED;
    }
    const output = await this.blender.runApproved({ instance, source: code, file: null, private: caller.bound });
    return output.trim() === '' ? 'The code ran and printed nothing.' : output;
  }

  private async makeTicket(args: Args, caller: ToolCaller): Promise<string> {
    const title = s(args['title']);
    const plan = s(args['plan']);
    if (title === null || plan === null) {
      return 'Error: title and plan are required.';
    }
    // The crew may not read private folders, and a picture shows them as well as a text.
    if (caller.bound || this.images.current?.private === true) {
      return HAND_OVER_BOUND;
    }
    const deliverables = s(args['deliverables']);
    const description = deliverables === null ? plan : `${plan}\n\n### Deliverables\n\n${deliverables}`;
    const picture = this.images.current?.base64 ?? null;
    const refused = await this.refusedCall(TOOL.makeTicket, { title, description, picture: picture === null ? 'none' : 'the picture in the Blender panel' }, caller);
    if (refused !== null) {
      return refused;
    }
    const ok = await this.ports.makeTicket({ title, description, imageBase64: picture }, caller.signal);
    // The hand-over is one way: Crew creates the ticket after this and tells the owner itself.
    return ok ? `The ticket "${title}" was handed to the Crew plugin, which shows the owner the new ticket or why it could not be made.` : 'Error: the Crew plugin is not available, so no ticket was made.';
  }
}
