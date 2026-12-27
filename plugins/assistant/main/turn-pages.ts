/** The pages one turn read in a tab, by the call that read them: a round's calls run one after the other. */
import type { ChatPageMeta, ChatToolEntry } from '../../../shared/conversation';
import type { ToolCallEvent } from '../../../shared/llm';
import type { WebTabPage } from '../../../shared/plugin-api';

export class TurnPages {
  private readonly calls: { readonly event: ToolCallEvent; page?: WebTabPage }[] = [];

  heard(event: ToolCallEvent): void {
    if (event.phase === 'start') {
      this.calls.push({ event });
    }
  }

  /** The call that runs; null before the first one. */
  running(): ToolCallEvent | null {
    return this.calls.at(-1)?.event ?? null;
  }

  /** The call that runs has this page now; null before the first call. */
  at(page: WebTabPage): ToolCallEvent | null {
    const call = this.calls.at(-1);
    if (call === undefined) {
      return null;
    }
    call.page = page;
    return call.event;
  }

  /** For the chat's note. A model may use an id twice: the calls with one id are taken in their order. */
  meta(tool: readonly ChatToolEntry[]): ChatPageMeta[] {
    const left = [...this.calls];
    return tool.flatMap((entry, call) => {
      const at = entry.kind === 'call' ? left.findIndex(({ event }) => event.id === entry.id && event.name === entry.name) : -1;
      const page = at < 0 ? undefined : left.splice(at, 1)[0]?.page;
      if (page === undefined) {
        return [];
      }
      const { need: _need, ...kept } = page;
      return [{ call, ...kept }];
    });
  }
}
