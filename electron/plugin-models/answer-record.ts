/** What a program's answer was made of so far: its replies, the calls of each and what they answered (ADR-0211). */
import { addUsage, answerText, type ChatMessage, type LlmChatResult, type LlmUsage, type ToolAnswer } from '../../shared/llm';

/** What stands for a call whose program closed the connection, or that the end of the answer cut off. Prompt text. */
export const GIVEN_UP = 'Error: this call was given up before it was answered.';

interface Call {
  readonly id: string;
  readonly name: string;
  readonly argsJson: string;
  answer?: string;
}

/** One reply of the model: its words, then the calls it makes. */
interface Reply {
  text: string;
  reasoning: string;
  readonly calls: Call[];
}

const newReply = (): Reply => ({ text: '', reasoning: '', calls: [] });

export class AnswerRecord {
  private readonly replies: Reply[] = [newReply()];
  private readonly usage: LlmUsage = {};
  private calls = 0;
  /** How often the model began a reply. */
  steps = 0;
  /** The user's round budget ran out. */
  budgetUsedUp = false;

  text(piece: string): void {
    this.afterCalls().text += piece;
  }

  reasoning(piece: string): void {
    this.afterCalls().reasoning += piece;
  }

  used(usage: LlmUsage): void {
    addUsage(this.usage, usage);
  }

  /** The model begins a new reply. */
  step(): void {
    this.steps++;
    const { text, reasoning, calls } = this.last;
    if (text !== '' || reasoning !== '' || calls.length > 0) {
      this.replies.push(newReply());
    }
  }

  /** Which reply asks now, counted from 1 over those with calls: the round of a tool loop. */
  round(): number {
    return this.replies.filter((reply) => reply.calls.length > 0 || reply === this.last).length;
  }

  call(name: string, argsJson: string): { readonly id: string; answered(answer: ToolAnswer): void } {
    const call: Call = { id: `call-${++this.calls}`, name, argsJson };
    this.last.calls.push(call);
    return { id: call.id, answered: (answer) => void (call.answer = answerText(answer)) };
  }

  /** `final`: the text of the answer; absent: what the last reply says. */
  result(final?: string): LlmChatResult {
    const reasoning = this.replies.flatMap((reply) => (reply.reasoning === '' ? [] : [reply.reasoning])).join('\n\n');
    const toolTrace = this.replies.flatMap(traceOf);
    return {
      text: final ?? (this.last.calls.length === 0 ? this.last.text : ''),
      ...(reasoning === '' ? {} : { reasoning }),
      ...(Object.keys(this.usage).length === 0 ? {} : { usage: this.usage }),
      ...(toolTrace.length === 0 ? {} : { toolTrace }),
      ...(this.budgetUsedUp ? { toolBudgetExhausted: true } : {}),
    };
  }

  private get last(): Reply {
    return this.replies.at(-1)!;
  }

  /** Words after answered calls are a new reply, also where the plugin did not say so. */
  private afterCalls(): Reply {
    if (this.last.calls.length > 0 && this.last.calls.every(({ answer }) => answer !== undefined)) {
      this.step();
    }
    return this.last;
  }
}

/** As the tool loop keeps it: the reply with its calls, then what each answered. */
function traceOf({ text, calls }: Reply): ChatMessage[] {
  if (calls.length === 0) {
    return [];
  }
  return [
    { role: 'assistant', content: text === '' ? null : text, tool_calls: calls.map(({ id, name, argsJson }) => ({ id, type: 'function', function: { name, arguments: argsJson } })) },
    ...calls.map(({ id, answer }): ChatMessage => ({ role: 'tool', tool_call_id: id, content: answer ?? GIVEN_UP })),
  ];
}
