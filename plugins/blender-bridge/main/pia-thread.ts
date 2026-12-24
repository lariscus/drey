/**
 * One Blender conversation. A turn holds the one it began in, so what it still brings after *New thread* lands in the
 * conversation it belongs to, which nobody shows any more, and never in the next one.
 */
import type { ChatMessage, LlmChatResult } from '../../../shared/llm';
import type { ThreadEntry, ThreadState } from '../shared/thread';
import { ThreadBinding } from './pia-binding';

let counter = 0;
export const nextId = (): string => `bt-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export class PiaThread {
  readonly id = nextId();
  readonly binding = new ThreadBinding();
  readonly history: ChatMessage[] = [];
  notice: string | null = null;
  busy = false;
  /** The running model call's task id; null between calls. */
  task: string | null = null;
  private readonly entries: ThreadEntry[] = [];

  state(): ThreadState {
    return { id: this.id, title: 'Blender', entries: [...this.entries], notice: this.notice, busy: this.busy };
  }

  add(entry: Omit<ThreadEntry, 'id' | 'at'>): void {
    this.entries.push({ id: nextId(), at: new Date().toISOString(), ...entry });
  }

  /** The call joins the replayed conversation: the user turn, the tool rounds, the answer. */
  remember(turnText: string, result: LlmChatResult): void {
    this.history.push({ role: 'user', content: turnText });
    const trace = [...(result.toolTrace ?? [])];
    this.history.push(...trace);
    const last = trace[trace.length - 1];
    if (!(last?.role === 'assistant' && last.content === result.text)) {
      this.history.push({ role: 'assistant', content: result.text });
    }
    if (result.text.trim() !== '') {
      this.add({ role: 'agent', text: result.text });
    }
  }
}
