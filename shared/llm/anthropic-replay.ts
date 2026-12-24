/**
 * req-947: an Anthropic assistant reply kept for the next round of the tool loop. A Claude model that thinks
 * returns `thinking` blocks (summarized text plus a `signature`) and `redacted_thinking` blocks (opaque `data`);
 * in a tool round the assistant turn must go back with those blocks unchanged and in their order, before and
 * between its `tool_use` blocks.
 *
 * The recorder watches the same events as the stream sink (`stream-assembly.ts`), on its own, only when the
 * request asked for the thinking — the sink's own assembly never changes. The replay is all or nothing: when any
 * block of the reply cannot go back exactly as it came (a thinking block without a signature, a redacted block
 * without data, a block type this app does not know, a blank text block, tool input that is not a JSON object,
 * events that contradict each other, a delta type this app does not know), the reply has no replay at all, and
 * the result names why in a few fixed words for the log. Sending no thinking block of a turn is
 * allowed; sending some of them, or a reshaped block, is not.
 */
import type { AnthropicReplayBlock } from './llm';

type Recorded =
  | { kind: 'text'; text: string }
  | { kind: 'tool_use'; id?: string; name?: string; json: string }
  | { kind: 'thinking'; thinking: string; signature: string }
  | { kind: 'redacted'; data: string }
  | { kind: 'other' };

interface StreamEvent {
  type?: unknown;
  index?: unknown;
  content_block?: { type?: unknown; text?: unknown; id?: unknown; name?: unknown; thinking?: unknown; signature?: unknown; data?: unknown };
  delta?: { type?: unknown; text?: unknown; thinking?: unknown; signature?: unknown; partial_json?: unknown };
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

function startedOf(block: StreamEvent['content_block']): Recorded {
  switch (block?.type) {
    case 'text':
      return { kind: 'text', text: str(block.text) };
    case 'tool_use':
      return { kind: 'tool_use', ...(typeof block.id === 'string' ? { id: block.id } : {}), ...(typeof block.name === 'string' ? { name: block.name } : {}), json: '' };
    case 'thinking':
      return { kind: 'thinking', thinking: str(block.thinking), signature: str(block.signature) };
    case 'redacted_thinking':
      return { kind: 'redacted', data: str(block.data) };
    default:
      return { kind: 'other' };
  }
}

/** The block a delta without its start opens. */
function openedBy(kind: Recorded['kind']): Recorded {
  if (kind === 'thinking') {
    return { kind: 'thinking', thinking: '', signature: '' };
  }
  return kind === 'tool_use' ? { kind: 'tool_use', json: '' } : { kind: 'text', text: '' };
}

/** Grows a block by one delta; false when the delta does not belong to a block of that kind. */
function grow(block: Recorded, delta: NonNullable<StreamEvent['delta']>): boolean {
  if (delta.type === 'text_delta' && block.kind === 'text') {
    block.text += str(delta.text);
  } else if (delta.type === 'thinking_delta' && block.kind === 'thinking') {
    block.thinking += str(delta.thinking);
  } else if (delta.type === 'signature_delta' && block.kind === 'thinking') {
    block.signature += str(delta.signature);
  } else if (delta.type === 'input_json_delta' && block.kind === 'tool_use') {
    block.json += str(delta.partial_json);
  } else {
    return false;
  }
  return true;
}

const DELTA_KINDS: Readonly<Record<string, Recorded['kind']>> = {
  text_delta: 'text',
  thinking_delta: 'thinking',
  signature_delta: 'thinking',
  input_json_delta: 'tool_use',
};

/** What a kept reply gives the next round: its blocks, or — when one could not go back exactly — why none go back. */
export interface ReplayFields {
  replay?: AnthropicReplayBlock[];
  /** A reply with thinking that has no replay: the reason in a few fixed words, never the reply's own text. */
  replayDropped?: string;
}

/** Records one streamed reply's blocks by index, for {@link ReplayRecorder.result}. */
export class ReplayRecorder {
  private readonly blocks = new Map<number, Recorded>();
  private readonly order: number[] = [];
  private broken: string | null = null;

  push(payload: unknown): void {
    if (payload === null || typeof payload !== 'object') {
      return;
    }
    const event = payload as StreamEvent;
    if (event.index !== undefined && typeof event.index !== 'number') {
      return;
    }
    const index = typeof event.index === 'number' ? event.index : 0;
    if (event.type === 'content_block_start') {
      this.place(index, startedOf(event.content_block));
    } else if (event.type === 'content_block_delta') {
      this.grow(index, event.delta);
    }
  }

  /** The reply as it goes back (see the module comment). `toolIds` are the sink's call ids, in order. */
  result(toolIds: readonly string[]): ReplayFields {
    const ordered = this.order.map((index) => this.blocks.get(index)!);
    if (!ordered.some((block) => block.kind === 'thinking' || block.kind === 'redacted')) {
      return {};
    }
    if (this.broken !== null) {
      return { replayDropped: this.broken };
    }
    return replayOf(ordered, toolIds);
  }

  private grow(index: number, delta: StreamEvent['delta']): void {
    const kind = typeof delta?.type === 'string' ? DELTA_KINDS[delta.type] : undefined;
    if (kind === undefined || delta === undefined) {
      if (this.blocks.has(index)) {
        // A delta this app does not know, at a block it records: the block cannot go back exactly.
        this.broken = 'an unknown delta type';
      }
      return;
    }
    if (!this.blocks.has(index)) {
      this.place(index, openedBy(kind));
    }
    if (!grow(this.blocks.get(index)!, delta)) {
      this.broken = 'a delta of another kind at one block';
    }
  }

  private place(index: number, block: Recorded): void {
    if (this.blocks.has(index)) {
      this.broken = 'a second start at one block';
    } else {
      this.order.push(index);
    }
    this.blocks.set(index, block);
  }
}

/** A tool_use input exactly as received: a JSON object (an input that never streamed is the API's `{}`); null otherwise. */
function inputOf(json: string): Record<string, unknown> | null {
  if (json === '') {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function toolOf(block: Extract<Recorded, { kind: 'tool_use' }>, id: string | undefined): AnthropicReplayBlock | string {
  const input = inputOf(block.json);
  if (input === null) {
    return 'tool input that is not a JSON object';
  }
  return id === undefined || id !== block.id || block.name === undefined || block.name === '' ? 'a tool call the reply does not match' : { type: 'tool_use', id, name: block.name, input };
}

/** One recorded block as it goes back, or why it cannot go back exactly. `toolId` is the sink's id of the next call. */
function wireOf(block: Recorded, toolId: () => string | undefined): AnthropicReplayBlock | string {
  switch (block.kind) {
    case 'thinking':
      return block.signature === '' ? 'unsigned thinking' : { type: 'thinking', thinking: block.thinking, signature: block.signature };
    case 'redacted':
      return block.data === '' ? 'redacted thinking without data' : { type: 'redacted_thinking', data: block.data };
    case 'text':
      return block.text.trim() === '' ? 'a blank text block' : { type: 'text', text: block.text };
    case 'tool_use':
      return toolOf(block, toolId());
    default:
      return 'an unknown block type';
  }
}

function replayOf(ordered: readonly Recorded[], toolIds: readonly string[]): ReplayFields {
  let call = 0;
  const out: AnthropicReplayBlock[] = [];
  for (const block of ordered) {
    const wire = wireOf(block, () => toolIds[call++]);
    if (typeof wire === 'string') {
      return { replayDropped: wire };
    }
    out.push(wire);
  }
  return call === toolIds.length ? { replay: out } : { replayDropped: 'a tool call the reply does not match' };
}
