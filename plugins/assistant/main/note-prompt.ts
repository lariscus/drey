/**
 * A note turn's prompt (req-581; ADR-0071, ADR-0118): the one context
 * assembler's caller. The assistant's fixed parts (`system-prompt.ts`) are layers like any other;
 * the companion's layers stand before them (its identity first, then what it knows); on a concept and a review the
 * role is the first of the assistant's parts, the owner's own instructions follow it, then what earlier work learned. The
 * assembler (`shared/llm` `assemble`) alone builds the message that goes out and says what it
 * built. A second prompt builder there is none.
 *
 * The owner's turn is his message; what changes per turn (the diff of his changes, req-674) rides it. The
 * conversation is the chat note's replay, cut into turns so the assembler can measure and drop
 * them whole.
 *
 * Pure: layers, history and budget in, messages and manifest out.
 */
import { assemble, budgetOf, type Assembly, type ChatMessage, type ContextLayer, type HistoryTurn, type PromptBudget } from '../../../shared/llm';
import { systemLayers, type SystemPromptInput } from './system-prompt';

export interface NotePromptInput {
  /** The assistant's fixed parts (ADR-0071): what is attached to this call. */
  readonly prompt: SystemPromptInput;
  /** The companion's layers in prompt order — the provider's, or the seed identity where none is offered. */
  readonly companion: readonly ContextLayer[];
  /** What the owner wrote for whoever writes for him, on a turn whose role is not the companion's: it follows that role. */
  readonly instructions?: readonly ContextLayer[];
  /** What earlier work learned (`lessons.ts`), on the same turns: it follows those instructions. */
  readonly lessons?: ContextLayer;
  /** The conversation so far, as the chat note replays it. */
  readonly history: readonly HistoryTurn[];
  /** The owner's message: his words, the note, the files, the vault context. */
  readonly userBody: string;
  readonly budget: PromptBudget;
  /** The tools whose answers the model can fetch again, where its window is known: old ones give way before words do. */
  readonly again?: ReadonlySet<string>;
}

/**
 * The conversation as the chat note replays it, cut into turns (req-581): a user message is one
 * turn; everything after it until the next user message is one assistant turn — its tool calls,
 * their results, its answer — sent as it is. The assembler measures and drops a turn whole.
 */
export function historyTurnsOf(messages: readonly ChatMessage[]): HistoryTurn[] {
  const turns: HistoryTurn[] = [];
  let open: { index: number; messages: ChatMessage[] } | null = null;
  for (const message of messages) {
    if (message.role === 'user') {
      turns.push({ role: 'user', text: message.content ?? '' });
      open = null;
    } else if (open === null) {
      turns.push({ role: 'assistant', text: message.content ?? '', messages: [message] });
      open = { index: turns.length - 1, messages: [message] };
    } else {
      open.messages.push(message);
      turns[open.index] = { role: 'assistant', text: turns[open.index]!.text, messages: [...open.messages] };
    }
  }
  return turns;
}

/** A note turn's prompt: the system message with the companion's layers first, the history, the owner's turn. */
export function buildNotePrompt(input: NotePromptInput): Assembly {
  // 'message', not the engine's 'owner': on a note turn 'owner' is the companion's layer of the owner's instructions.
  const turn: ContextLayer[] = [{ id: 'message', group: 'turn', text: input.userBody }];
  const [role, ...rest] = systemLayers(input.prompt).filter((layer) => layer.text.trim() !== '');
  const own = [...(role === undefined ? [] : [role]), ...(input.instructions ?? []), ...(input.lessons === undefined ? [] : [input.lessons]), ...rest];
  return assemble({ system: [...input.companion, ...own], history: input.history, turn }, budgetOf(input.budget), input.again);
}
