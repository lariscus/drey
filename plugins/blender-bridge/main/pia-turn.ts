/**
 * The model's turns in the Blender conversation (req-638, brief §5 and §7.2–7.3).
 *
 * One turn: who answers (the companion a plugin brings and what it knows, `ctx.companion.layersProvider()`,
 * ADR-0118, else Drey's own assistant), the Blender layer, the conversation so far and the owner's words go through the one assembler (`assemble`); the call offers the
 * Blender tools, the companion's own tools and the vault tools.
 *
 * Tool results are text, and the providers take pictures only on the last
 * user message of a call. So a tool that makes a picture keeps it, and
 * when the call has ended the turn continues with one more call whose user
 * message carries that picture (the outer loop, at most three rounds). The
 * whole conversation is replayed each call: `sessionRef` is honoured only
 * by the CLI provider, which has no tools. A provider without pictures
 * gets the tools and a notice in the thread instead of a silent failure.
 */
import { LearnedWindows, PICTURE_TOKENS, againOf, assemble, budgetOf, partialOf, windowExceeded, type Assembly, type ChatMessage, type ContextLayer, type HistoryTurn, type LlmCapabilities, type LlmChatResult, type ToolSpec } from '../../../shared/llm';
import { seedIdentity } from '../../../packages/companion/src';
import type { CompanionLayer, CompanionLayersProvider } from '../../../shared/plugin-api';
import { DROPPED_PICTURE_NOTE, blenderLayerText, pictureTurnText } from '../shared/prompt';
import { toolSummary, type ThreadState } from '../shared/thread';
import { BLENDER_TOOLS, TOOL, blenderTools } from '../shared/tools';
import type { BlenderPicture, ImageStore } from './image-store';
import type { TurnProject } from './project-context';
import { SCENE_CLOSED } from './pia-binding';
import { PiaThread, nextId } from './pia-thread';
import type { ConversationPrivacy } from '../../../shared/conversation';
import { CONVERSATION_ENDED, type ToolCaller } from './tool-runner';
import { recorded, type RecordPorts } from './turn-record';

export interface TurnPorts extends RecordPorts {
  chat(messages: readonly ChatMessage[], options: Record<string, unknown>): Promise<LlmChatResult>;
  /** Stops the model call running under `taskId` (`options.taskId`). */
  cancel(taskId: string): void;
  capabilities(): LlmCapabilities;
  companion(): CompanionLayersProvider | null;
  /** The project file as a connection that may (`mayReadPrivate`) or may not read *Private* gets it. */
  project(mayReadPrivate: boolean): Promise<TurnProject>;
  vaultId(): string | null;
  /** ADR-0141: whether the connection this turn runs on may read *Private* (its flag, the model it routes to). */
  readsPrivate(): boolean;
  contextWindow(): Promise<number>;
  /** Whether that window is known and not assumed; absent: assumed. */
  windowKnown?(): Promise<boolean>;
  /** Whether something of a *Private* folder went into the running Blender; rejects when none answers. */
  scenePrivate(): Promise<boolean>;
  runBlenderTool(name: string, args: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<string>;
  /** The thread changed (an entry, busy, a notice): the renderer reads it again. */
  changed(state: ThreadState): void;
  /** Catalog strings the thread shows (main side `ctx.i18n`). */
  text(key: 'noTools' | 'noImages' | 'projectClosed' | 'failed' | 'bound' | 'scenePrivate' | 'left' | 'busy' | 'name'): string;
}

/** What every model call of one turn shares. */
interface TurnContext {
  readonly system: ContextLayer[];
  readonly tools: ToolSpec[];
  readonly provider: CompanionLayersProvider | null;
  readonly project: TurnProject;
}

type ToolReader = Pick<ToolCaller, 'mayReadPrivate' | 'project' | 'signal'>;

const MAX_PICTURE_ROUNDS = 3;
const MAX_OUTPUT = 4096;

export class PiaTurnHost {
  private thread = new PiaThread();
  /** The windows smaller than assumed, as their providers' refusals showed them. */
  private readonly windows = new LearnedWindows();

  constructor(
    private readonly ports: TurnPorts,
    private readonly images: ImageStore,
  ) {}

  state(): ThreadState {
    return this.thread.state();
  }

  /** Whether the thread `id` read *Private* content; a thread lives as long as this run, so any other is gone. */
  privacyOf(id: string): ConversationPrivacy {
    return id !== this.thread.id ? 'gone' : this.thread.binding.isBound() ? 'private' : 'open';
  }

  /** *New thread*: the old one's turn is stopped, and its pictures do not go with the new one. */
  reset(): ThreadState {
    const { task } = this.thread;
    this.thread = new PiaThread();
    this.images.clear();
    if (task !== null) {
      this.ports.cancel(task);
    }
    return this.publish(this.thread);
  }

  /** The owner sent something of a *Private* folder into Blender, where the next look or read shows it. */
  bind(): void {
    this.thread.binding.mark();
  }

  /** `sentIn`: the thread the message is for. Rejects when it was not taken: another thread is open, or a turn runs. `takesTickets`: Crew is there for one. */
  async send(text: string, sentIn?: string, takesTickets = false): Promise<ThreadState> {
    const { thread } = this;
    if (sentIn !== undefined && sentIn !== thread.id) {
      throw new Error(this.ports.text('left'));
    }
    if (thread.busy) {
      throw new Error(this.ports.text('busy'));
    }
    thread.busy = true;
    thread.add({ role: 'user', text });
    this.publish(thread);
    try {
      await this.turn(thread, text, takesTickets);
    } catch (error) {
      thread.add({ role: 'agent', text: '', error: { title: this.ports.text('failed'), lines: [error instanceof Error ? error.message : String(error)] } });
    } finally {
      thread.busy = false;
    }
    return this.publish(thread);
  }

  private async turn(thread: PiaThread, text: string, takesTickets: boolean): Promise<void> {
    const caps = this.ports.capabilities();
    if (!caps.tools) {
      thread.notice = this.ports.text('noTools');
      return;
    }
    const scenePrivate = await this.sceneRefusesOrBinds(thread);
    if (thread.notice !== null) {
      return;
    }
    const project = await this.ports.project(this.ports.readsPrivate());
    if (project.private) {
      thread.binding.mark();
    }
    thread.binding.noteForeign(project.foreign === undefined ? [] : [project.foreign]);
    const provider = this.ports.companion();
    const companionLayers: readonly CompanionLayer[] = (await provider?.layers({ readPrivate: thread.binding.mark }).catch(() => null)) ?? [{ id: 'identity', group: 'identity', text: seedIdentity(this.ports.text('name')) }];
    const tools: ToolSpec[] = [...blenderTools(takesTickets), ...(provider?.tools ?? [])];
    const offered = new Set([...tools.map((t) => t.name), 'vault_read', 'vault_edit', 'vault_write', 'vault_list', 'vault_search']);
    const system: ContextLayer[] = [...companionLayers.filter((l) => l.tool === undefined || offered.has(l.tool)).map((l): ContextLayer => ({ id: l.id, group: l.group, text: l.text })), { id: 'blender', group: 'standing', text: blenderLayerText(project.project, project.closed) }];
    if (!(await this.rounds(thread, text, { system, tools, provider, project }))) {
      thread.notice = this.ports.text('bound');
      return;
    }
    const unseen = this.images.unsent !== null && !caps.imageAttachments;
    thread.notice = unseen ? this.ports.text('noImages') : project.closed ? this.ports.text('projectClosed') : scenePrivate ? this.ports.text('scenePrivate') : null;
  }

  /**
   * Judges the turn before anything is read for it, and leaves the notice when it is refused. A Blender that holds
   * something of a *Private* folder binds every conversation until it is restarted. Answers whether it does.
   */
  private async sceneRefusesOrBinds(thread: PiaThread): Promise<boolean> {
    thread.notice = null;
    // No Blender answers: nothing to see in it now, and every tool asks again.
    const scenePrivate = await this.ports.scenePrivate().catch(() => false);
    const mayReadPrivate = this.ports.readsPrivate();
    if (!mayReadPrivate && scenePrivate) {
      thread.notice = this.ports.text('scenePrivate');
    } else if (thread.binding.refusesTurn(mayReadPrivate)) {
      thread.notice = this.ports.text('bound');
    } else if (scenePrivate) {
      thread.binding.mark();
    } else if (!mayReadPrivate && this.live(thread) && this.images.unsent?.private === true) {
      // A picture of a Blender that is gone, which this connection may not see.
      this.images.clear();
    }
    return scenePrivate;
  }

  /** The turn's model calls, one more for each picture a tool made; false when the connection may not go on. */
  private async rounds(thread: PiaThread, text: string, context: TurnContext): Promise<boolean> {
    const takesPictures = this.ports.capabilities().imageAttachments;
    let turnText = this.images.unsent?.source === 'dropped' ? `${DROPPED_PICTURE_NOTE}\n\n${text}` : text;
    for (let round = 0; round <= MAX_PICTURE_ROUNDS && this.live(thread); round++) {
      const picture = takesPictures ? this.images.unsent : null;
      if (picture?.private === true) {
        thread.binding.mark();
      }
      const result = await this.call(thread, context, turnText, picture);
      if (result === null) {
        return false;
      }
      thread.remember(turnText, result);
      if (!this.live(thread)) {
        break;
      }
      // One the owner dropped while the call ran is not the one that was sent.
      if (picture !== null) {
        this.images.markSent(picture);
      }
      const next = this.images.unsent;
      if (next === null || !takesPictures) {
        break;
      }
      turnText = pictureTurnText(next.source === 'viewport' ? 'viewport' : 'render');
    }
    return true;
  }

  /** One model call ({@link callWith}), sent once more with about half the thread where the model's window is smaller than assumed. */
  private async call(thread: PiaThread, context: TurnContext, turnText: string, picture: BlenderPicture | null): Promise<LlmChatResult | null> {
    const assumed = await this.ports.contextWindow();
    const { provider, model } = this.ports.connection();
    const key = `${provider} | ${model} | ${assumed}`;
    const send = async (window: number): Promise<{ readonly assembly: Assembly; readonly answer: Promise<LlmChatResult | null> }> => {
      const assembly = await this.assemblyOf(thread, context, turnText, picture === null ? window : window - PICTURE_TOKENS);
      return { assembly, answer: this.callWith(thread, context, { assembly, contextWindow: window, picture }) };
    };
    const window = this.windows.of(key, assumed);
    const first = await send(window);
    try {
      return await first.answer;
    } catch (error) {
      if (!windowExceeded(error)) {
        throw error;
      }
      this.windows.learn(key, window, first.assembly.manifest, error);
      if (partialOf(error) !== null) {
        throw error;
      }
      return (await send(this.windows.of(key, assumed))).answer;
    }
  }

  private async assemblyOf(thread: PiaThread, { system, tools }: TurnContext, turnText: string, contextTokens: number): Promise<Assembly> {
    return assemble(
      { system, history: historyTurnsOf(thread.history), turn: [{ id: 'message', group: 'turn', text: turnText }] },
      budgetOf({ contextTokens, maxOutputTokens: MAX_OUTPUT, tools }),
      (await this.ports.windowKnown?.()) === true ? againOf(tools) : undefined,
    );
  }

  /** Null when the conversation ended, or the connection Settings hold by now may not read what it read. */
  private async callWith(thread: PiaThread, { tools, provider, project }: TurnContext, { assembly, contextWindow, picture }: { readonly assembly: Assembly; readonly contextWindow: number; readonly picture: BlenderPicture | null }): Promise<LlmChatResult | null> {
    const vaultId = this.ports.vaultId();
    // Read right before the call, which routes to the same connection: Settings may have changed since the turn began.
    const mayReadPrivate = this.ports.readsPrivate();
    if (!this.live(thread) || thread.binding.refusesTurn(mayReadPrivate)) {
      return null;
    }
    thread.task = nextId();
    const options = {
      taskId: thread.task,
      tools,
      vaultTools: true,
      ...(vaultId !== null ? { vaultToolsScope: [vaultId] } : {}),
      ...(picture !== null ? { attachments: [{ kind: 'image' as const, mediaType: picture.mediaType, base64: picture.base64 }] } : {}),
      maxOutputTokens: MAX_OUTPUT,
      vaultToolsReadPrivate: thread.binding.mark,
      vaultToolsBound: thread.binding.isBound,
      vaultToolsReadForeign: thread.binding.noteForeign,
      vaultToolsForeign: thread.binding.foreign,
      onToolCall: (name: string, argsJson: string, signal?: AbortSignal) => this.onTool(thread, name, argsJson, provider, { mayReadPrivate, project: project.project, ...(signal === undefined ? {} : { signal }) }),
    };
    try {
      return await recorded(this.ports, { vaultId, thread: thread.id, contextWindow, assembly: assembly.manifest, options }, () => this.ports.chat(assembly.prompt.messages, options));
    } finally {
      thread.task = null;
    }
  }

  private async onTool(thread: PiaThread, name: string, argsJson: string, provider: CompanionLayersProvider | null, reader: ToolReader): Promise<string> {
    if (!this.live(thread)) {
      return CONVERSATION_ENDED;
    }
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(argsJson === '' ? '{}' : argsJson) as Record<string, unknown>;
    } catch {
      return 'Error: the arguments are not valid JSON.';
    }
    const isBlender = BLENDER_TOOLS.some((t) => t.name === name);
    const refusal = thread.binding.toolRefusal(name);
    const result = refusal !== null ? refusal : isBlender ? await this.blenderTool(thread, name, args, reader) : provider !== null ? await provider.call(name, args) : `Error: unknown tool ${name}.`;
    thread.add({ role: 'agent', text: '', tool: { name, summary: toolSummary(name, argsJson), ok: !result.startsWith('Error:') } });
    this.publish(thread);
    return result;
  }

  /** Runs a Blender tool once the Blender that answers now is known to hold nothing this connection may not see. */
  private async blenderTool(thread: PiaThread, name: string, args: Readonly<Record<string, unknown>>, reader: ToolReader): Promise<string> {
    if (name !== TOOL.makeTicket) {
      const scene = await this.ports.scenePrivate().catch((error: unknown) => `Error: ${error instanceof Error ? error.message : String(error)}`);
      if (typeof scene === 'string') {
        return scene;
      }
      if (scene && !reader.mayReadPrivate) {
        return SCENE_CLOSED;
      }
      if (scene) {
        thread.binding.mark();
      }
    }
    return this.ports.runBlenderTool(name, args, { ...reader, bound: thread.binding.isBound(), readPrivate: thread.binding.mark, foreign: thread.binding.foreign(), readForeign: thread.binding.noteForeign, current: () => this.live(thread) });
  }

  /** Whether `thread` is still the conversation; *New thread* ends the one before. */
  private live(thread: PiaThread): boolean {
    return thread === this.thread;
  }

  /** Shows `thread` while it is the conversation; answers what the owner sees now. */
  private publish(thread: PiaThread): ThreadState {
    const state = this.state();
    if (this.live(thread)) {
      this.ports.changed(state);
    }
    return state;
  }
}

/** A user message is one turn; everything until the next user message is one assistant turn (as the Assistant cuts it). */
export function historyTurnsOf(messages: readonly ChatMessage[]): HistoryTurn[] {
  const turns: HistoryTurn[] = [];
  let open: ChatMessage[] | null = null;
  for (const message of messages) {
    if (message.role === 'user') {
      turns.push({ role: 'user', text: message.content ?? '' });
      open = null;
    } else if (open === null) {
      open = [message];
      turns.push({ role: 'assistant', text: message.content ?? '', messages: open });
    } else {
      open.push(message);
      const index = turns.length - 1;
      turns[index] = { role: 'assistant', text: message.content ?? turns[index]!.text, messages: [...open] };
    }
  }
  return turns;
}
