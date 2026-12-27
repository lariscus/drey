/**
 * What stands in place of an old tool result once a conversation fills the model's window (req-608). Only what is sent
 * changes: the chat's note and the trace of an answer keep every result whole. One rule for the history of a chat
 * (`context-assembler.ts`) and for the rounds of one answer (`loop-room.ts`): from three quarters of the room on, the
 * oldest results go first, a quarter of the room at a time. The amount stays the same while the conversation grows by a
 * quarter, and with it the beginning a provider's prompt cache knows.
 */
import { cutText, cutWithBlocks } from './cut-with-blocks';
import type { ChatMessage, ToolSpec } from './llm';

/** A result up to this length always stays: a line in its place would save next to nothing. */
const STAYS = 800;
/** What stays of a result that is not to be fetched again. */
const HEAD = 500;
const ARGS = 200;

const START = 3 / 4;
const STEP = 1 / 4;

// Prompt text.
const REST = '[The rest of this answer is left out to save room. What the call did stands.]';
const PICTURES = '[The pictures of the tool answers above are left out to save room. Call the tool again if you need them.]';

/** The tools whose answer the model gets again by the same call, by name. */
export const againOf = (tools: readonly ToolSpec[]): ReadonlySet<string> => new Set(tools.filter((tool) => tool.again !== undefined).map(({ name }) => name));

/** Those of them whose answer the running answer follows: it stays whole there. */
export const keptOf = (tools: readonly ToolSpec[]): ReadonlySet<string> => new Set(tools.filter((tool) => tool.again === 'later').map(({ name }) => name));

/** How much of `size` goes, where `full` is all the room there is. */
export function tokensToClear(size: number, full: number): number {
  const step = full * STEP;
  return size <= full * START ? 0 : stepsOver(size - full * START, step);
}

/** `over` in whole steps. */
export const stepsOver = (over: number, step: number): number => (over <= 0 ? 0 : Math.ceil(over / step) * step);

type Call = { readonly name: string; readonly args: string };

function shortOf(content: string, call: Call | undefined, again: ReadonlySet<string>): string {
  if (call === undefined || !again.has(call.name)) {
    return `${cutWithBlocks(content, HEAD)}\n${REST}`;
  }
  const args = call.args.replace(/\s+/g, ' ');
  return `[Left out to save room: what ${call.name} ${args.length > ARGS ? `${cutText(args, ARGS)}…` : args} answered. Call it again if you need it.]`;
}

/**
 * The messages of `messages` that can be sent shorter, by their index, oldest first: long tool results, and the pictures
 * of a round. Never the words of either side, nor what the tools of `kept` answered. Nothing at all where a turn goes back with its thinking (`replay_content`):
 * the signature of a thinking block holds only while every message before it is unchanged.
 */
export function shortResults(messages: readonly ChatMessage[], again: ReadonlySet<string>, kept: ReadonlySet<string> = new Set()): ReadonlyMap<number, ChatMessage> {
  const short = new Map<number, ChatMessage>();
  if (messages.some((message) => message.replay_content !== undefined)) {
    return short;
  }
  // A local server may use one id in every round: a result belongs to the newest call before it.
  const calls = new Map<string, Call>();
  let round: readonly string[] = [];
  for (const [at, message] of messages.entries()) {
    if (message.role === 'assistant') {
      round = (message.tool_calls ?? []).map((call) => call.function.name);
      message.tool_calls?.forEach((call) => calls.set(call.id, { name: call.function.name, args: call.function.arguments }));
    } else if (message.role === 'tool' && (message.content ?? '').length > STAYS) {
      const call = calls.get(message.tool_call_id ?? '');
      if (call === undefined || !kept.has(call.name)) {
        short.set(at, { ...message, content: shortOf(message.content!, call, again) });
      }
    } else if (message.pictures !== undefined && round.length > 0 && round.every((name) => again.has(name))) {
      short.set(at, { role: message.role, content: PICTURES });
    }
  }
  return short;
}
