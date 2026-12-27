/**
 * The one tool loop (ADR-0071): ask the model, run the tools it calls,
 * feed the results back, until it answers in text. Both of Drey's HTTP
 * providers and the tickets engine's `ChatTurn` run it (req-539, step
 * C0a). It imports nothing from a host: a caller hands it a
 * {@link ToolLoopPort} — one function that performs a single request in
 * its own dialect, and the error an empty reply becomes in that host.
 * Everything a model can get wrong is handled here, once:
 *
 * - only a tool that was offered runs; an unknown name, broken or
 *   mistyped arguments and a tool that throws all come back to the model
 *   as an `Error: …` result it can act on — none of them fails the call;
 * - a result is capped, with a hint how to narrow the call;
 * - a reply cut off by the output limit never runs its (half-written)
 *   calls;
 * - a call written into the reply text instead of the native field is
 *   read (`parseTextToolCalls`);
 * - when the round budget is used up the model gets one closing round
 *   that asks for the answer without tools, instead of an empty reply; the same before the model's context window is
 *   outgrown, where the caller names it and sending old results shorter is not enough (`LoopRoom`);
 * - a round that fails after tools have run says what they did (`withPartial`);
 * - an endpoint that refuses the very first request with tools attached
 *   is retried without them, and the result says so;
 * - the loop owns delta forwarding: a provider that streams a round
 *   forwards its text through the `emit` it was handed, and the loop
 *   delivers a non-streamed final round's text as exactly one `onDelta`
 *   call — no provider can double-deliver.
 */
import { cancelledError, isAbortError, isSignalAborted } from '../abort';
import { TOOL_RESULT_HEAD_MAX, type AnthropicReplayBlock, type ChatAttachment, type ChatMessage, type ChatToolCall, type LlmChatResult, type LlmUsage, type ToolCallEvent, type ToolSpec } from './llm';
import { cutText } from './cut-with-blocks';
import { type ClearedAnswer, LoopRoom, NO_ROOM, type ContextRoom } from './loop-room';
import { withPartial } from './partial-result';
import { parseTextToolCalls } from './text-tool-calls';
import { answerPictures, answerText, picturesTurn, type ToolAnswer } from './tool-pictures';
import { checkToolArgs } from './tool-args';

/**
 * What the loop reads of a call's options — a structural subset of the
 * Electron providers' `LlmChatOptions`, so those pass through unchanged.
 */
export interface ToolLoopOptions {
  /** ADR-0014: the only cancellation path; a cancel rejects with an `AbortError`. */
  signal?: AbortSignal;
  /** The tools offered; only these run. */
  tools?: readonly ToolSpec[];
  /** Runs one checked call; what it answers goes back to the model. */
  onToolCall?: (name: string, argsJson: string, signal?: AbortSignal) => Promise<ToolAnswer>;
  /** Round budget (`DEFAULT_TOOL_ROUNDS` when absent). */
  maxToolRounds?: number;
  /** The model's context window, where it is known; absent: the loop does not look. */
  room?: ContextRoom;
  /** An answer of this loop no longer goes to the model whole (`LoopRoom`): the host forgets that the model has it. */
  onCleared?: (cleared: ClearedAnswer) => void;
  /**
   * Tools whose answer ends the turn (req-677): when one of them answers without `Error:`, its result
   * is the turn's text, word for word — the model gets no round to add to it. For a tool whose answer
   * is a fixed sentence the owner must read as it stands.
   */
  finalTools?: readonly string[];
  /**
   * A call that did not run: an unlisted tool, arguments that failed the check, a reply cut off mid-call. `answer`
   * is what the loop would tell the model; the host returns what the model gets instead (its own guard against a
   * model that repeats the same refused call). Absent = `answer`, as before.
   */
  onRefusedCall?: (name: string, argsJson: string, answer: string) => string;
  /** One `start` and one `end` per call that runs. */
  onToolEvent?: (event: ToolCallEvent) => void;
  /** Text as it arrives; a non-streamed final round arrives as exactly one call. */
  onDelta?: (delta: string) => void;
  /** Reasoning fragments as they arrive (display-only). */
  onReasoning?: (delta: string) => void;
}

/** Round budget when the caller names none. */
export const DEFAULT_TOOL_ROUNDS = 12;

/**
 * The one limit of a tool result, its cut line included. A tool that cuts by itself (web fetch) stays below it, so
 * its own line is never cut off again.
 */
export const TOOL_RESULT_MAX_CHARS = 20_000;
/** The room {@link capResult} keeps for the line that says the cut. */
const CUT_LINE_ROOM = 200;

/**
 * How a request treats the tools: `tools` offers them, `closing` still
 * declares them (a transcript holding tool calls needs the declarations)
 * but forbids a call, `plain` sends none.
 */
export type ToolMode = 'tools' | 'closing' | 'plain';

/** One model reply, in the canonical shape. */
export interface ModelReply {
  text: string;
  toolCalls: ChatToolCall[];
  /** The reply stopped at the output limit, or at a full context window (`contextFull`). */
  truncated: boolean;
  contextFull?: true;
  /** This round's reasoning fragments, joined (display-only, never the reply). */
  reasoning?: string;
  usage?: LlmUsage;
  /**
   * req-947: the reply as the provider must get it back in the next round (Anthropic thinking blocks with their
   * signatures); the loop puts it on the assistant turn when the turn's calls are the reply's own native calls.
   */
  replay?: AnthropicReplayBlock[];
}

/**
 * One request in the provider's dialect. `first` is true until a tool has
 * run: only then may the provider answer `'tools-rejected'` (the endpoint
 * refused the request because of the tools) instead of throwing.
 * `emit` forwards one text delta of this round as it streams in; a
 * non-streamed round never calls it, and the loop — not the provider —
 * decides what still reaches the caller's `onDelta`. `emitReasoning`
 * forwards one reasoning fragment the same way.
 */
export type RequestRound = (
  convo: readonly ChatMessage[],
  mode: ToolMode,
  first: boolean,
  emit: (delta: string) => void,
  emitReasoning: (delta: string) => void,
) => Promise<ModelReply | 'tools-rejected'>;

/**
 * The provider port (req-539), defined here at its one consumer: send a
 * request (streaming its deltas and reporting its usage through the
 * {@link ModelReply}), and classify the two failures the loop itself
 * recognises — tools refused on the first request (`'tools-rejected'`) and
 * an empty reply, which becomes the host's own error type.
 */
export interface ToolLoopPort {
  readonly request: RequestRound;
  /** The error an endpoint that answered with nothing rejects with. */
  emptyReply(message: string): Error;
}

const CLOSING_NOTE =
  'The tool budget for this question is used up. Do not call any more tools. Answer now from what you have found so far, and say plainly what you could not check.';

const CUT_OFF_ERROR =
  'Error: your reply was cut off by the output limit before this call was complete, so nothing was run — call the tool again with shorter arguments (several smaller edits instead of one large one).';

/**
 * A tool call as an OpenAI-compatible server sent it, in the canonical
 * shape. Local servers are loose here: the id can be missing and the
 * arguments can arrive as an object instead of a JSON string.
 */
export function toChatToolCall(raw: unknown, index: number): ChatToolCall {
  const call = (raw !== null && typeof raw === 'object' ? raw : {}) as {
    id?: unknown;
    function?: { name?: unknown; arguments?: unknown };
  };
  const args = call.function?.arguments;
  return {
    id: typeof call.id === 'string' && call.id !== '' ? call.id : `call-${index}`,
    type: 'function',
    function: {
      name: typeof call.function?.name === 'string' ? call.function.name : '',
      arguments: typeof args === 'string' ? args : JSON.stringify(args ?? {}),
    },
  };
}

/** req-777: the first non-empty line of what the model received, clipped to {@link TOOL_RESULT_HEAD_MAX}. */
export function resultHeadOf(result: string): string {
  const line = result.split(/\r?\n/).find((part) => part.trim() !== '') ?? '';
  const trimmed = line.trim();
  return trimmed.length > TOOL_RESULT_HEAD_MAX ? `${trimmed.slice(0, TOOL_RESULT_HEAD_MAX - 1)}…` : trimmed;
}

/** A tool result as the model receives it: past {@link TOOL_RESULT_MAX_CHARS} its head and the cut line (req-781: the harness endpoint caps the same way). */
export function capResult(result: string, around = 0): string {
  if (result.length + around <= TOOL_RESULT_MAX_CHARS) {
    return result;
  }
  const kept = Math.max(0, TOOL_RESULT_MAX_CHARS - CUT_LINE_ROOM - around);
  return `${cutText(result, kept)}\n[… cut after ${kept} of ${result.length} characters — narrow the call (a smaller range, a more specific query) to see the rest]`;
}

function isValidJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function addUsage(total: LlmUsage, usage: LlmUsage | undefined): void {
  if (usage?.inputTokens !== undefined) {
    total.inputTokens = (total.inputTokens ?? 0) + usage.inputTokens;
  }
  if (usage?.outputTokens !== undefined) {
    total.outputTokens = (total.outputTokens ?? 0) + usage.outputTokens;
  }
  if (usage?.cacheReadTokens !== undefined) {
    total.cacheReadTokens = (total.cacheReadTokens ?? 0) + usage.cacheReadTokens;
  }
  if (usage?.cacheCreationTokens !== undefined) {
    total.cacheCreationTokens = (total.cacheCreationTokens ?? 0) + usage.cacheCreationTokens;
  }
  if (usage !== undefined) {
    total.rounds = (total.rounds ?? 0) + 1;
  }
}

/** What the model gets for a call that did not run: the loop's own answer, or the host's word on it. */
function refused(call: ChatToolCall, options: ToolLoopOptions, answer: string): string {
  return options.onRefusedCall === undefined ? answer : options.onRefusedCall(call.function.name, call.function.arguments, answer);
}

/** Runs one call the model asked for; always resolves to what the model gets back. */
async function runCall(
  call: ChatToolCall,
  specs: ReadonlyMap<string, ToolSpec>,
  options: ToolLoopOptions,
): Promise<ToolAnswer> {
  // A cancel that arrived while another call of the round ran: this
  // queued call never starts, and the ask rejects like the one before it.
  if (isSignalAborted(options.signal)) {
    throw cancelledError();
  }
  const name = call.function.name;
  const spec = specs.get(name);
  if (spec === undefined) {
    return refused(call, options, `Error: there is no tool "${name}" — the tools you can call are: ${[...specs.keys()].join(', ')}.`);
  }
  const checked = checkToolArgs(spec, call.function.arguments);
  if (!checked.ok) {
    return refused(call, options, checked.error);
  }
  const argsJson = JSON.stringify(checked.args);
  options.onToolEvent?.({ phase: 'start', id: call.id, name, argsJson });
  let result: string;
  let pictures: readonly ChatAttachment[] = [];
  try {
    const answer = await options.onToolCall!(name, argsJson, options.signal);
    result = capResult(answerText(answer));
    pictures = answerPictures(answer);
  } catch (err) {
    if (isAbortError(err) || isSignalAborted(options.signal)) {
      throw err;
    }
    result = `Error: ${name} failed — ${err instanceof Error ? err.message : String(err)}`;
  }
  options.onToolEvent?.({
    phase: 'end',
    id: call.id,
    name,
    argsJson,
    ok: !result.startsWith('Error:'),
    resultHead: resultHeadOf(result),
  });
  return pictures.length === 0 ? result : { text: result, pictures };
}

const CONTEXT_FULL_HINT = " The model's context window is full: start a new chat or attach less.";

/** Why a reply that carried only thinking has no answer: the output limit cut it, or it ended without reporting a cut. */
function thinkingOnlyHint(characters: number, truncated: boolean): string {
  return truncated
    ? ` The reply carried ${characters} characters of the model's thinking — the output limit cut it before the answer began. Raise the output limit in Settings → Assistant.`
    : ` The reply carried ${characters} characters of the model's thinking and ended without an answer; it did not report a cut. Ask again.`;
}

export async function runToolLoop(
  messages: readonly ChatMessage[],
  options: ToolLoopOptions,
  port: ToolLoopPort,
): Promise<LlmChatResult> {
  const specs = new Map((options.tools ?? []).map((spec) => [spec.name, spec]));
  const offered = new Set(specs.keys());
  const maxRounds = options.maxToolRounds ?? DEFAULT_TOOL_ROUNDS;
  const convo: ChatMessage[] = [...messages];
  const toolTrace: ChatMessage[] = [];
  const usage: LlmUsage = {};
  const room = new LoopRoom(options.room, convo, options);
  let mode: ToolMode = specs.size > 0 && options.onToolCall !== undefined ? 'tools' : 'plain';
  let toolsDropped = false;
  let budgetExhausted = false;
  let rounds = 0;
  // Whether the round in flight has already streamed its text through
  // `emit` — the final round decides what `finish` forwards.
  let roundEmitted = false;
  // Every round's reasoning, joined — display-only, so no dedupe against
  // the non-streamed fallback is needed (it never enters `text`).
  let reasoning = '';
  const emit = (delta: string): void => {
    if (delta === '') {
      return;
    }
    roundEmitted = true;
    options.onDelta?.(delta);
  };
  const emitReasoning = (delta: string): void => {
    if (delta !== '') {
      options.onReasoning?.(delta);
    }
  };

  const soFar = (text: string): LlmChatResult => ({
    text,
    ...(reasoning !== '' ? { reasoning } : {}),
    ...(Object.keys(usage).length > 0 ? { usage } : {}),
    ...(toolTrace.length > 0 ? { toolTrace } : {}),
    ...(toolsDropped ? { toolsDropped } : {}),
    ...(budgetExhausted ? { toolBudgetExhausted: budgetExhausted } : {}),
  });
  const finish = (text: string, cut?: Pick<ModelReply, 'truncated' | 'contextFull'>): LlmChatResult => {
    // A final round that streamed has already delivered its text delta
    // by delta; a non-streamed one forwards the whole text exactly once,
    // so a caller never branches on capability to render the reply.
    if (text !== '' && !roundEmitted) {
      options.onDelta?.(text);
    }
    return {
      ...soFar(text),
      ...(cut?.truncated ? { truncated: true } : {}),
      ...(cut?.contextFull ? { contextFull: true as const } : {}),
    };
  };
  const close = (): void => {
    convo.push({ role: 'user', content: CLOSING_NOTE });
    mode = 'closing';
  };

  for (;;) {
    roundEmitted = false;
    const reply = await port.request(convo, mode, toolTrace.length === 0, emit, emitReasoning).catch((error: unknown) => {
      throw withPartial(error, soFar(''));
    });
    if (reply === 'tools-rejected') {
      mode = 'plain';
      toolsDropped = true;
      continue;
    }
    addUsage(usage, reply.usage);
    room.counted(reply.usage);
    if (reply.reasoning !== undefined && reply.reasoning !== '') {
      reasoning = reasoning === '' ? reply.reasoning : `${reasoning}\n\n${reply.reasoning}`;
    }

    let { text, toolCalls } = reply;
    let replay = reply.replay;
    if (mode === 'tools' && toolCalls.length === 0 && text !== '') {
      const written = parseTextToolCalls(text, offered);
      if (written !== null) {
        ({ text } = written);
        toolCalls = written.calls;
        // The calls were read from the text: the provider's blocks no longer describe this turn.
        replay = undefined;
      }
    }

    if (mode === 'tools' && toolCalls.length > 0) {
      if (rounds >= maxRounds) {
        budgetExhausted = true;
        close();
        continue;
      }
      rounds++;
      // A call whose arguments are not JSON goes back into the transcript
      // as `{}`: an endpoint may refuse a transcript it cannot parse.
      const assistantTurn: ChatMessage = {
        role: 'assistant',
        content: text !== '' ? text : null,
        tool_calls: toolCalls.map((call) =>
          isValidJson(call.function.arguments)
            ? call
            : { ...call, function: { ...call.function, arguments: '{}' } },
        ),
        ...(replay === undefined || replay.length === 0 ? {} : { replay_content: replay }),
      };
      convo.push(assistantTurn);
      toolTrace.push(assistantTurn);
      let final: string | null = null;
      const shown: ChatAttachment[] = [];
      for (const call of toolCalls) {
        const answer = room.full ? NO_ROOM : reply.truncated ? refused(call, options, CUT_OFF_ERROR) : await runCall(call, specs, options);
        const result = answerText(answer);
        const pictures = answerPictures(answer);
        const toolTurn: ChatMessage = { role: 'tool', tool_call_id: call.id, content: room.full ? result : room.take(call, result, pictures.length) };
        shown.push(...(room.full ? [] : pictures));
        convo.push(toolTurn);
        toolTrace.push(toolTurn);
        if (final === null && (options.finalTools ?? []).includes(call.function.name) && !result.startsWith('Error:')) {
          final = result;
        }
      }
      if (final !== null) {
        // req-677: the tool's answer is the turn's text; a lead-in the round streamed is superseded.
        roundEmitted = false;
        return finish(final);
      }
      const picturesOfRound = picturesTurn(shown);
      if (picturesOfRound !== null) {
        convo.push(picturesOfRound);
      }
      if (room.full) {
        budgetExhausted = true;
        close();
      }
      continue;
    }

    if (text !== '') {
      return finish(text, reply);
    }
    if (mode === 'tools' && toolTrace.length > 0) {
      // Tools ran but the model said nothing: ask once for the answer.
      close();
      continue;
    }
    if (toolTrace.length > 0) {
      return finish('');
    }
    // Silent-empty is how "no response" looked to the user — surface it.
    // With reasoning present: a reply the output limit cut inside the
    // model's thinking (D-108), or — not cut — a reply that ended after
    // its thinking with no answer (req-947: say which).
    const hint = reply.contextFull ? CONTEXT_FULL_HINT : reasoning === '' ? '' : thinkingOnlyHint(reasoning.length, reply.truncated);
    throw port.emptyReply(`The endpoint returned no message content.${hint}`);
  }
}
